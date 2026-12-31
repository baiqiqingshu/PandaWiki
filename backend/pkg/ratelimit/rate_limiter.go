package ratelimit

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/chaitin/panda-wiki/log"
	"github.com/chaitin/panda-wiki/store/cache"
)

type RateLimiter struct {
	logger *log.Logger
	cache  *cache.Cache
}

func NewRateLimiter(logger *log.Logger, cache *cache.Cache) *RateLimiter {
	return &RateLimiter{
		logger: logger,
		cache:  cache,
	}
}

const (
	LockThreshold1    = 5  // 第一次锁定阈值
	LockThreshold2    = 10 // 第二次锁定阈值
	LockThreshold3    = 15 // 第三次锁定阈值
	AttemptsKeyExpiry = 24 * time.Hour
)

// CheckIPLocked checks if the IP is currently locked
// Returns:
// - bool: whether the IP is locked
// - time.Duration: remaining lockout duration
func (r *RateLimiter) CheckIPLocked(ctx context.Context, ip string) (bool, time.Duration) {
	if db := r.cache.Postgres; db != nil {
		var seconds int64
		err := db.QueryRowContext(ctx, `SELECT ceil(extract(epoch FROM locked_until-now()))::bigint
			FROM manual_login_attempts WHERE ip=$1 AND locked_until > now()`, ip).Scan(&seconds)
		if errors.Is(err, sql.ErrNoRows) {
			return false, 0
		}
		if err != nil {
			r.logger.Error("failed to check login lock", "error", err)
			return true, time.Minute
		}
		return true, time.Duration(seconds) * time.Second
	}
	lockKey := fmt.Sprintf("login_lock:%s", ip)

	ttl, err := r.cache.TTL(ctx, lockKey).Result()
	if err != nil {
		r.logger.Error("failed to check lock status", "error", err, "ip", ip)
		return false, 0
	}

	if ttl > 0 {
		return true, ttl
	}

	return false, 0
}

func (r *RateLimiter) LockAttempt(ctx context.Context, ip string) {
	if r.cache.Postgres != nil {
		if err := r.recordFailure(ctx, ip); err != nil {
			r.logger.Error("failed to persist login failure", "error", err)
		}
		return
	}
	attemptsKey := fmt.Sprintf("login_attempts:%s", ip)
	lockKey := fmt.Sprintf("login_lock:%s", ip)

	attempts, err := r.cache.Incr(ctx, attemptsKey).Result()
	if err != nil {
		r.logger.Error("failed to increment attempts", "error", err, "ip", ip)
		return
	}

	if err := r.cache.Expire(ctx, attemptsKey, AttemptsKeyExpiry).Err(); err != nil {
		r.logger.Error("failed to set expiry on attempts key", "error", err, "ip", ip)
	}

	if duration := lockDuration(attempts); duration > 0 {
		if err := r.cache.Set(ctx, lockKey, 1, duration).Err(); err != nil {
			r.logger.Error("failed to set lock key", "error", err, "ip", ip)
			return
		}
		r.logger.Info("IP has been locked", "ip", ip, "lockDuration", duration)
	}
}

func lockDuration(attempts int64) time.Duration {
	switch {
	case attempts == LockThreshold1:
		return time.Minute
	case attempts == LockThreshold2:
		return 15 * time.Minute
	case attempts >= LockThreshold3 && attempts%5 == 0:
		return time.Hour
	}
	return 0
}

func (r *RateLimiter) recordFailure(ctx context.Context, ip string) error {
	r.cache.CleanupExpired(ctx)
	tx, err := r.cache.Postgres.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var attempts int64
	err = tx.QueryRowContext(ctx, `INSERT INTO manual_login_attempts AS a (ip, attempts, expires_at)
		VALUES ($1, 1, now() + $2 * interval '1 second')
		ON CONFLICT (ip) DO UPDATE SET
			attempts = CASE WHEN a.expires_at <= now() THEN 1 ELSE a.attempts + 1 END,
			expires_at = excluded.expires_at RETURNING attempts`, ip, AttemptsKeyExpiry.Seconds()).Scan(&attempts)
	if err != nil {
		return err
	}
	if duration := lockDuration(attempts); duration > 0 {
		if _, err := tx.ExecContext(ctx, `UPDATE manual_login_attempts
			SET locked_until=now() + $2 * interval '1 second' WHERE ip=$1`, ip, duration.Seconds()); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ResetLoginAttempts resets the login attempt counter and lock for an IP
func (r *RateLimiter) ResetLoginAttempts(ctx context.Context, ip string) error {
	if db := r.cache.Postgres; db != nil {
		_, err := db.ExecContext(ctx, `DELETE FROM manual_login_attempts WHERE ip=$1`, ip)
		return err
	}
	attemptsKey := fmt.Sprintf("login_attempts:%s", ip)
	lockKey := fmt.Sprintf("login_lock:%s", ip)

	pipe := r.cache.Pipeline()
	pipe.Del(ctx, attemptsKey)
	pipe.Del(ctx, lockKey)
	_, err := pipe.Exec(ctx)
	if err != nil && !errors.Is(err, redis.Nil) {
		return fmt.Errorf("failed to reset login attempts: %w", err)
	}
	return nil
}
