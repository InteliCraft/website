use super::*;
use axum::{extract::Query, response::Redirect};

const FLOW: &str = "__Host-intelicraft_oauth";
const CALLBACK: &str = "/api/auth/github/callback";
fn random() -> String {
    URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
}
fn flow_cookie(value: &str, age: u32) -> String {
    format!("{FLOW}={value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age={age}")
}
#[derive(Deserialize)]
pub struct Login {
    return_to: Option<String>,
}
pub async fn login(
    State(app): State<App>,
    headers: HeaderMap,
    Query(query): Query<Login>,
) -> Result<Response, Code> {
    let target = app
        .origin
        .join(query.return_to.as_deref().unwrap_or("/"))
        .map_err(|_| Code::BAD_REQUEST)?;
    if target.origin() != app.origin.origin()
        || !target.username().is_empty()
        || target.password().is_some()
        || target.path().starts_with("/api/")
    {
        return Err(Code::BAD_REQUEST);
    }
    if cfg!(feature = "mock") {
        return finish(
            &app,
            &headers,
            Profile {
                id: 123,
                login: "octodev".into(),
                name: Some("Alex Developer".into()),
                avatar_url: "/mark.svg".into(),
                created_at: "2015-02-01T00:00:00Z".into(),
            },
            target.as_str(),
        )
        .await;
    }
    let (browser, state, verifier) = (random(), random(), random());
    sqlx::query("DELETE FROM attempts WHERE expires<=unixepoch()")
        .execute(&app.db)
        .await
        .map_err(db_error)?;
    let inserted = sqlx::query(
        "INSERT INTO attempts SELECT ?,?,?,?,unixepoch()+600
         WHERE (SELECT COUNT(*) FROM attempts)<4096",
    )
    .bind(hash(&browser))
    .bind(&state)
    .bind(&verifier)
    .bind(target.as_str())
    .execute(&app.db)
    .await
    .map_err(db_error)?;
    if inserted.rows_affected() == 0 {
        return Err(Code::TOO_MANY_REQUESTS);
    }
    let url = Url::parse_with_params(
        "https://github.com/login/oauth/authorize",
        [
            ("client_id", app.client_id.as_str()),
            ("redirect_uri", app.origin.join(CALLBACK).unwrap().as_str()),
            ("state", &state),
            ("code_challenge", &hash(&verifier)),
            ("code_challenge_method", "S256"),
            ("scope", ""),
        ],
    )
    .unwrap();
    Ok((
        [(SET_COOKIE, flow_cookie(&browser, 600))],
        Redirect::to(url.as_str()),
    )
        .into_response())
}

#[derive(Deserialize)]
pub struct Callback {
    code: String,
    state: String,
}
#[derive(Deserialize)]
struct Token {
    access_token: String,
}
#[derive(Deserialize)]
struct Profile {
    id: u64,
    login: String,
    name: Option<String>,
    avatar_url: String,
    created_at: String,
}
async fn github<T: serde::de::DeserializeOwned>(
    request: reqwest::RequestBuilder,
) -> Result<T, Code> {
    let response = request
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|_| Code::BAD_GATEWAY)?;
    if !response.status().is_success() {
        return Err(Code::BAD_GATEWAY);
    }
    response.json().await.map_err(|_| Code::BAD_GATEWAY)
}
pub async fn callback(
    State(app): State<App>,
    headers: HeaderMap,
    Query(query): Query<Callback>,
) -> Result<Response, Code> {
    let (verifier, target): (String, String) = sqlx::query_as(
        "DELETE FROM attempts WHERE browser=? AND state=?
         AND expires>unixepoch() RETURNING verifier,target",
    )
    .bind(hash(cookie(&headers, FLOW)))
    .bind(query.state)
    .fetch_optional(&app.db)
    .await
    .map_err(db_error)?
    .ok_or(Code::BAD_REQUEST)?;
    let token: Token = github(
        app.http
            .post("https://github.com/login/oauth/access_token")
            .form(&[
                ("code", query.code.as_str()),
                ("client_id", &app.client_id),
                ("client_secret", &app.client_secret),
                ("redirect_uri", app.origin.join(CALLBACK).unwrap().as_str()),
                ("code_verifier", &verifier),
            ]),
    )
    .await?;
    let profile = github(
        app.http
            .get("https://api.github.com/user")
            .bearer_auth(token.access_token),
    )
    .await?;
    finish(&app, &headers, profile, &target).await
}

async fn finish(
    app: &App,
    headers: &HeaderMap,
    profile: Profile,
    target: &str,
) -> Result<Response, Code> {
    let id = profile.id.to_string();
    let value = random();
    let mut tx = app.db.begin().await.map_err(db_error)?;
    sqlx::query(
        "INSERT INTO users(id,login,name,avatar_url,created_at) VALUES(?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET login=excluded.login,avatar_url=excluded.avatar_url",
    )
    .bind(&id)
    .bind(&profile.login)
    .bind(profile.name.as_deref().unwrap_or(&profile.login))
    .bind(profile.avatar_url)
    .bind(profile.created_at)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    sqlx::query("DELETE FROM sessions WHERE expires<=unixepoch() OR hash=?")
        .bind(hash(cookie(headers, SESSION)))
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    sqlx::query("INSERT INTO sessions VALUES(?,?,unixepoch()+?)")
        .bind(hash(&value))
        .bind(id)
        .bind(WEEK)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    tx.commit().await.map_err(db_error)?;
    let mut response = Redirect::to(target).into_response();
    response
        .headers_mut()
        .append(SET_COOKIE, flow_cookie("", 0).parse().unwrap());
    response
        .headers_mut()
        .append(SET_COOKIE, set_session(app, &value, WEEK).parse().unwrap());
    Ok(response)
}

#[cfg(all(test, not(feature = "mock")))]
mod tests {
    use super::*;

    async fn setup() -> App {
        let db = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("schema.sql"))
            .execute(&db)
            .await
            .unwrap();
        Arc::new(Config {
            db,
            origin: Url::parse("https://intelicraft.dev").unwrap(),
            http: Client::new(),
            market: "https://plugins.intelicraft.dev".into(),
            bearer: random(),
            client_id: "client".into(),
            client_secret: random(),
        })
    }
    fn first_cookie(response: &Response) -> &str {
        response
            .headers()
            .get_all(SET_COOKIE)
            .iter()
            .next()
            .unwrap()
            .to_str()
            .unwrap()
    }
    #[tokio::test]
    async fn oauth_uses_pkce_and_rejects_mismatched_state() {
        let app = setup().await;
        let result = login(
            State(app.clone()),
            HeaderMap::new(),
            Query(Login {
                return_to: Some("/plugins/".into()),
            }),
        )
        .await
        .unwrap();
        let redirect = Url::parse(header(result.headers(), "location")).unwrap();
        assert_eq!(redirect.host_str(), Some("github.com"));
        let params = redirect
            .query_pairs()
            .collect::<std::collections::HashMap<_, _>>();
        assert_eq!(params["code_challenge_method"], "S256");
        let verifier: String = sqlx::query_scalar("SELECT verifier FROM attempts")
            .fetch_one(&app.db)
            .await
            .unwrap();
        assert_eq!(params["code_challenge"], hash(&verifier));
        let auth_cookie = first_cookie(&result);
        assert!(auth_cookie.starts_with("__Host-"));
        assert!(!auth_cookie.contains("Domain="));
        let mut headers = HeaderMap::new();
        headers.insert(
            COOKIE,
            auth_cookie.split(';').next().unwrap().parse().unwrap(),
        );
        let rejected = callback(
            State(app),
            headers,
            Query(Callback {
                state: "wrong".into(),
                code: "ignored".into(),
            }),
        )
        .await;
        assert_eq!(rejected.unwrap_err(), Code::BAD_REQUEST);
    }
    #[tokio::test]
    async fn shared_cookie_expires_and_lookup_requires_service_credentials() {
        let app = setup().await;
        let profile = Profile {
            id: 77,
            login: "tester".into(),
            name: None,
            avatar_url: "".into(),
            created_at: "2020-01-01T00:00:00Z".into(),
        };
        let response = finish(&app, &HeaderMap::new(), profile, "/").await.unwrap();
        let issued = response
            .headers()
            .get_all(SET_COOKIE)
            .iter()
            .nth(1)
            .unwrap()
            .to_str()
            .unwrap();
        for attr in [
            "Secure",
            "HttpOnly",
            "SameSite=Lax",
            "Domain=intelicraft.dev",
            "Path=/",
        ] {
            assert!(issued.contains(attr))
        }
        let mut headers = HeaderMap::new();
        headers.insert(COOKIE, issued.split(';').next().unwrap().parse().unwrap());
        assert!(matches!(
            session(State(app.clone()), headers.clone()).await,
            Err(Code::FORBIDDEN)
        ));
        headers.insert(
            AUTHORIZATION,
            format!("Bearer {}", app.bearer).parse().unwrap(),
        );
        let Json(user) = session(State(app.clone()), headers.clone()).await.unwrap();
        assert_eq!(user.id, "77");
        assert!(user.bio.is_none());
        sqlx::query("UPDATE sessions SET expires=unixepoch()-1")
            .execute(&app.db)
            .await
            .unwrap();
        assert!(matches!(
            session(State(app), headers).await,
            Err(Code::UNAUTHORIZED)
        ));
    }
}
