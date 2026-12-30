use super::*;

fn sample() -> Session {
    Session {
        client: Client::builder().redirect(reqwest::redirect::Policy::none()).build().unwrap(),
        sites: sites(json!([
            {"id":"site-1","url":"https://demo.atlassian.net","name":"Exemplo","scopes":["read:jira-work","read:jira-user"]},
            {"id":"excluido","url":"https://demo.atlassian.net","name":"Exemplo","scopes":["read:jira-user"]}
        ])).unwrap(),
        expires: Instant::now()+Duration::from_secs(60),
        token:"fixture-only".into(),id:"session".into(),
    }
}
#[test]
fn permits_only_sites_from_the_grant_and_read_operations() {
    let s = sample();
    assert_eq!(s.sites.len(), 1);
    for cloud in ["excluido", "site-1/../site-2", "https://example.org", ""] {
        assert!(s.request(cloud, Query::Account).is_err());
    }
    for invalid in [
        json!({"type":"comment","body":"text"}),
        json!({"type":"assigned","code":"ABC","jql":"custom"}),
        json!({"type":"projects","offset":-1}),
    ] {
        assert!(serde_json::from_value::<Query>(invalid).is_err());
    }
    for code in ["", "123", "ABC OR 1", "ABC\"", "../ABC"] {
        assert!(s
            .request(
                "site-1",
                Query::Assigned {
                    code: code.into(),
                    token: None
                }
            )
            .is_err());
    }
    let acct = s
        .request("site-1", Query::Account)
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(
        acct.url().as_str(),
        "https://api.atlassian.com/ex/jira/site-1/rest/api/3/myself"
    );
    let list = s
        .request("site-1", Query::Projects { offset: 50 })
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(list.url().query(), Some("startAt=50&maxResults=50"));
    let req = s
        .request(
            "site-1",
            Query::Assigned {
                code: "APP".into(),
                token: Some("cursor".into()),
            },
        )
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(req.url().path(), "/ex/jira/site-1/rest/api/3/search/jql");
    assert_eq!(req.method(), reqwest::Method::POST);
    let body: Value = serde_json::from_slice(req.body().unwrap().as_bytes().unwrap()).unwrap();
    assert_eq!(body["nextPageToken"], "cursor");
    assert!(body["jql"]
        .as_str()
        .unwrap()
        .starts_with("project = \"APP\" AND "));
    assert!(req.headers()["Authorization"].is_sensitive());
}
#[test]
fn isolates_project_and_session_and_discards_expired_grants() {
    let sessions = Connections::default();
    sessions.0.lock().unwrap().insert(1, Arc::new(sample()));
    assert!(sessions.get(1, "session").is_ok());
    assert!(sessions.get(2, "session").is_err());
    assert!(sessions.get(1, "old").is_err());
    let mut expired = sample();
    expired.expires = Instant::now();
    sessions.0.lock().unwrap().insert(1, Arc::new(expired));
    assert!(sessions.get(1, "session").is_err());
    assert!(sessions.0.lock().unwrap().is_empty());
}
#[tokio::test]
async fn http_fixture_hides_errors_and_limits_response_size() {
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let serve = tokio::spawn(async move {
        for status in [401, 403, 429, 500, 200, 200] {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buf = [0; 2048];
            let n = stream.read(&mut buf).await.unwrap();
            assert!(n > 0);
            stream.write_all(format!("HTTP/1.1 {status} Fixture\r\nConnection: close\r\n\r\n{{\"internal\":true}}").as_bytes()).await.unwrap();
        }
    });
    let client = Client::builder().no_proxy().build().unwrap();
    let get = || client.get(format!("http://{addr}/"));
    for code in [401, 403, 429, 500] {
        assert_eq!(response(get(), LIMIT).await.unwrap_err(), status(code));
    }
    assert!(response(get(), 4).await.is_err());
    assert_eq!(
        response(get(), LIMIT).await.unwrap(),
        json!({"internal":true})
    );
    serve.await.unwrap();
}
