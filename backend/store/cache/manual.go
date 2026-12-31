package cache

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/redis/go-redis/v9"
)

// Expiry is always checked on read. Bound physical cleanup per process without
// starting a background worker in the API, consumer or migration binary.
func (c *Cache) CleanupExpired(ctx context.Context) {
	now := time.Now().Unix()
	last := c.lastCleanup.Load()
	if now-last < 60 || !c.lastCleanup.CompareAndSwap(last, now) {
		return
	}
	for _, table := range []string{"manual_state", "manual_login_attempts", "manual_geo"} {
		_, err := c.Postgres.ExecContext(ctx, `DELETE FROM `+table+` WHERE ctid IN
			(SELECT ctid FROM `+table+` WHERE expires_at <= now() ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED)`)
		if err != nil {
			slog.WarnContext(ctx, "failed to clean expired manual state", "table", table, "error", err)
		}
	}
}

// ReadState separates session IDs and signing secrets from caller-supplied cache keys.
func (c *Cache) ReadState(ctx context.Context, scope, key string) ([]byte, error) {
	var data []byte
	err := c.Postgres.QueryRowContext(ctx, `
		SELECT value FROM manual_state WHERE scope=$1 AND key=$2
		AND (expires_at IS NULL OR expires_at > now())`, scope, key).Scan(&data)
	return data, err
}

func (c *Cache) WriteState(ctx context.Context, scope, key string, data []byte, ttl time.Duration, nx bool) (bool, error) {
	c.CleanupExpired(ctx)
	query := `INSERT INTO manual_state AS s (scope, key, value, expires_at)
		VALUES ($1, $2, $3, now() + NULLIF($4::bigint, 0) * interval '1 microsecond')
		ON CONFLICT (scope, key) DO UPDATE SET value=excluded.value, expires_at=excluded.expires_at`
	if nx {
		query += ` WHERE s.expires_at <= now()`
	}
	res, err := c.Postgres.ExecContext(ctx, query, scope, key, data, ttl.Microseconds())
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

func (c *Cache) Get(ctx context.Context, key string) *redis.StringCmd {
	if c.Postgres == nil {
		return c.Client.Get(ctx, key)
	}
	data, err := c.ReadState(ctx, "cache", key)
	if errors.Is(err, sql.ErrNoRows) {
		err = redis.Nil
	}
	return redis.NewStringResult(string(data), err)
}

func cacheBytes(value any) []byte {
	if data, ok := value.([]byte); ok {
		return data
	}
	return []byte(fmt.Sprint(value))
}

func (c *Cache) Set(ctx context.Context, key string, value any, ttl time.Duration) *redis.StatusCmd {
	if c.Postgres == nil {
		return c.Client.Set(ctx, key, value, ttl)
	}
	_, err := c.WriteState(ctx, "cache", key, cacheBytes(value), ttl, false)
	return redis.NewStatusResult("OK", err)
}

func (c *Cache) SetNX(ctx context.Context, key string, value any, ttl time.Duration) *redis.BoolCmd {
	if c.Postgres == nil {
		return c.Client.SetNX(ctx, key, value, ttl)
	}
	ok, err := c.WriteState(ctx, "cache", key, cacheBytes(value), ttl, true)
	return redis.NewBoolResult(ok, err)
}

func (c *Cache) GeoCounts(ctx context.Context, bucket string) (map[string]string, error) {
	if c.Postgres == nil {
		return c.HGetAll(ctx, bucket).Result()
	}
	rows, err := c.Postgres.QueryContext(ctx, `SELECT field, count FROM manual_geo
		WHERE bucket=$1 AND expires_at > now()`, bucket)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]string)
	for rows.Next() {
		var field, count string
		if err := rows.Scan(&field, &count); err != nil {
			return nil, err
		}
		out[field] = count
	}
	return out, rows.Err()
}
