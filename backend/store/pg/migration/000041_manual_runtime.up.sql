-- 重复身份必须在升级前核对，不能自动合并权限。
CREATE UNIQUE INDEX auths_kb_source_union_unique ON auths (kb_id, source_type, union_id);

CREATE TABLE manual_state (
    scope text NOT NULL,
    key text NOT NULL,
    value bytea NOT NULL,
    expires_at timestamptz,
    PRIMARY KEY (scope, key)
);
CREATE INDEX manual_state_expiry ON manual_state (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE manual_login_attempts (
    ip text PRIMARY KEY,
    attempts bigint NOT NULL,
    expires_at timestamptz NOT NULL,
    locked_until timestamptz
);
CREATE INDEX manual_login_expiry ON manual_login_attempts (expires_at);

CREATE TABLE manual_geo (
    bucket text NOT NULL,
    field text NOT NULL,
    count bigint NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (bucket, field)
);
CREATE INDEX manual_geo_expiry ON manual_geo (expires_at);
