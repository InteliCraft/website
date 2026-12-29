mod oauth;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderMap, StatusCode as Code, header::*},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
};
use std::{env, sync::Arc, time::Duration};
use subtle::ConstantTimeEq;

const SESSION: &str = "__Secure-intelicraft_session";
const WEEK: u32 = 604800;
type App = Arc<Config>;
struct Config {
    db: SqlitePool,
    http: Client,
    origin: Url,
    market: String,
    bearer: String,
    client_id: String,
    client_secret: String,
}
fn required(key: &str) -> String {
    env::var(key)
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| panic!("Missing {key}"))
}

#[tokio::main]
async fn main() {
    let mock = cfg!(feature = "mock");
    let (origin, market, path, id, secret) = if mock {
        (
            "http://localhost:4321".into(),
            "http://localhost:4322".into(),
            ":memory:".into(),
            String::new(),
            String::new(),
        )
    } else {
        (
            required("SITE_ORIGIN"),
            required("PUBLIC_API_URL"),
            required("DATABASE_PATH"),
            required("GITHUB_CLIENT_ID"),
            required("GITHUB_CLIENT_SECRET"),
        )
    };
    for url in [&origin, &market] {
        let parsed = Url::parse(url).expect("Invalid origin");
        assert!(
            parsed.origin().ascii_serialization() == *url && (mock || parsed.scheme() == "https")
        );
    }
    let bearer = required("WEBSITE_SESSION_SECRET");
    assert!(bearer.len() >= 32);
    let db = SqlitePoolOptions::new()
        .max_connections(if mock { 1 } else { 5 })
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(true)
                .foreign_keys(true),
        )
        .await
        .expect("Cannot open database");
    sqlx::raw_sql(include_str!("schema.sql"))
        .execute(&db)
        .await
        .unwrap();
    let state = Arc::new(Config {
        db,
        origin: Url::parse(&origin).unwrap(),
        market,
        bearer,
        client_id: id,
        client_secret: secret,
        http: Client::builder()
            .user_agent("Intelicraft-website")
            .timeout(Duration::from_secs(8))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap(),
    });
    let app = Router::new()
        .route("/api/auth/github/login", get(oauth::login))
        .route("/api/auth/github/callback", get(oauth::callback))
        .route("/api/auth/logout", post(logout))
        .route("/api/me", get(me).patch(edit).delete(remove))
        .route("/api/session", get(session))
        .layer(DefaultBodyLimit::max(4096))
        .layer(middleware::from_fn_with_state(state.clone(), protect))
        .with_state(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:4323")
        .await
        .unwrap();
    println!("Accounts ready");
    axum::serve(listener, app).await.unwrap();
}

async fn protect(State(app): State<App>, req: Request, next: Next) -> Response {
    if !matches!(req.method().as_str(), "GET" | "HEAD")
        && (header(req.headers(), "origin") != app.origin.origin().ascii_serialization()
            || header(req.headers(), "content-type").split(';').next() != Some("application/json"))
    {
        return Code::FORBIDDEN.into_response();
    }
    let mut response = next.run(req).await;
    response
        .headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
        .headers_mut()
        .insert(REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    response
}
fn header<'a>(headers: &'a HeaderMap, name: &str) -> &'a str {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
}
fn cookie<'a>(headers: &'a HeaderMap, key: &str) -> &'a str {
    let mut values = headers
        .get_all(COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .filter(|(k, _)| *k == key)
        .map(|(_, v)| v);
    match (values.next(), values.next()) {
        (Some(value), None) => value,
        _ => "",
    }
}
fn set_session(app: &App, value: &str, age: u32) -> String {
    let domain = if cfg!(feature = "mock") {
        String::new()
    } else {
        format!("; Domain={}", app.origin.host_str().unwrap())
    };
    format!("{SESSION}={value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age={age}{domain}")
}
fn hash(value: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(value))
}
fn db_error(_: sqlx::Error) -> Code {
    Code::INTERNAL_SERVER_ERROR
}

#[derive(Serialize, sqlx::FromRow)]
struct User {
    id: String,
    login: String,
    name: String,
    avatar_url: String,
    created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    bio: Option<String>,
}
async fn current(app: &App, headers: &HeaderMap) -> Result<User, Code> {
    sqlx::query_as(
        "SELECT users.* FROM users JOIN sessions ON users.id=sessions.user
         WHERE hash=? AND expires>unixepoch()",
    )
    .bind(hash(cookie(headers, SESSION)))
    .fetch_optional(&app.db)
    .await
    .map_err(db_error)?
    .ok_or(Code::UNAUTHORIZED)
}
async fn session(State(app): State<App>, headers: HeaderMap) -> Result<Json<User>, Code> {
    let expected = hash(&format!("Bearer {}", app.bearer));
    if !bool::from(
        expected
            .as_bytes()
            .ct_eq(hash(header(&headers, "authorization")).as_bytes()),
    ) {
        return Err(Code::FORBIDDEN);
    }
    let mut user = current(&app, &headers).await?;
    user.bio = None;
    Ok(Json(user))
}
async fn me(State(app): State<App>, headers: HeaderMap) -> Result<Json<User>, Code> {
    current(&app, &headers).await.map(Json)
}
#[derive(Deserialize)]
struct Changes {
    name: String,
    bio: String,
}
async fn edit(
    State(app): State<App>,
    headers: HeaderMap,
    Json(data): Json<Changes>,
) -> Result<Code, Code> {
    let user = current(&app, &headers).await?;
    if data.name.trim().is_empty()
        || data.name.chars().count() > 80
        || data.bio.chars().count() > 320
    {
        return Err(Code::BAD_REQUEST);
    }
    sqlx::query("UPDATE users SET name=?,bio=? WHERE id=?")
        .bind(data.name.trim())
        .bind(data.bio.trim())
        .bind(user.id)
        .execute(&app.db)
        .await
        .map_err(db_error)?;
    Ok(Code::NO_CONTENT)
}
fn clear(app: &App) -> Response {
    ([(SET_COOKIE, set_session(app, "", 0))], Code::NO_CONTENT).into_response()
}
async fn logout(State(app): State<App>, headers: HeaderMap) -> Result<Response, Code> {
    sqlx::query("DELETE FROM sessions WHERE hash=?")
        .bind(hash(cookie(&headers, SESSION)))
        .execute(&app.db)
        .await
        .map_err(db_error)?;
    Ok(clear(&app))
}
#[derive(Deserialize)]
struct Confirmation {
    confirm: String,
}
async fn remove(
    State(app): State<App>,
    headers: HeaderMap,
    Json(data): Json<Confirmation>,
) -> Result<Response, Code> {
    let user = current(&app, &headers).await?;
    if data.confirm != user.login {
        return Err(Code::BAD_REQUEST);
    }
    // The marketplace validates the still-live session before erasing its data.
    let response = app
        .http
        .delete(format!("{}/v1/me", app.market))
        .header(ORIGIN, app.origin.origin().ascii_serialization())
        .header(CONTENT_TYPE, "application/json")
        .header(COOKIE, format!("{SESSION}={}", cookie(&headers, SESSION)))
        .send()
        .await
        .map_err(|_| Code::SERVICE_UNAVAILABLE)?;
    if !response.status().is_success() {
        return Err(Code::SERVICE_UNAVAILABLE);
    }
    sqlx::query("DELETE FROM users WHERE id=?")
        .bind(user.id)
        .execute(&app.db)
        .await
        .map_err(db_error)?;
    Ok(clear(&app))
}
