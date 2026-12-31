package cache

import (
	"context"
	"database/sql"
	"sync/atomic"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/chaitin/panda-wiki/config"
	"github.com/chaitin/panda-wiki/store/pg"
)

type Cache struct {
	*redis.Client
	Postgres    *sql.DB
	lastCleanup atomic.Int64
}

func NewCache(cfg *config.Config, db *pg.DB) (*Cache, error) {
	if config.IsManualMode() {
		pool, err := db.DB.DB()
		if err != nil {
			return nil, err
		}
		return &Cache{Postgres: pool}, nil
	}
	rdb := redis.NewClient(&redis.Options{
		Addr:     cfg.Redis.Addr,
		Password: cfg.Redis.Password,
	})
	// test connection
	if err := rdb.Ping(context.Background()).Err(); err != nil {
		return nil, err
	}
	return &Cache{
		Client: rdb,
	}, nil
}

func (cache *Cache) GetOrSet(ctx context.Context, key string, value interface{}, expiration time.Duration) (interface{}, error) {
	if cache.Postgres != nil {
		var secret string
		err := cache.Postgres.QueryRowContext(ctx, `
			INSERT INTO manual_state AS s (scope, key, value) VALUES ('secret', $1, $2)
			ON CONFLICT (scope, key) DO UPDATE SET value = s.value RETURNING value`,
			key, cacheBytes(value)).Scan(&secret)
		return secret, err
	}
	// Try to get the value from cache
	val, err := cache.Get(ctx, key).Result()
	if err == redis.Nil {
		// If not found, set the value
		if err := cache.Set(ctx, key, value, expiration).Err(); err != nil {
			return nil, err
		}
		return value, nil
	} else if err != nil {
		return nil, err
	}
	return val, nil
}

// DeleteKeysWithPrefix 删除所有指定前缀的 key
func (cache *Cache) DeleteKeysWithPrefix(ctx context.Context, prefix string) error {
	if cache.Postgres != nil {
		_, err := cache.Postgres.ExecContext(ctx, `DELETE FROM manual_state WHERE scope='cache' AND starts_with(key, $1)`, prefix)
		return err
	}
	iter := cache.Scan(ctx, 0, prefix+"*", 0).Iterator()
	for iter.Next(ctx) {
		if err := cache.Del(ctx, iter.Val()).Err(); err != nil {
			return err
		}
	}
	if err := iter.Err(); err != nil {
		return err
	}
	return nil
}

func (cache *Cache) AcquireLock(ctx context.Context, key string) bool {
	result, err := cache.SetNX(ctx, key, true, 10*time.Second).Result()
	if err != nil {
		return false
	}
	return result
}

func (cache *Cache) ReleaseLock(ctx context.Context, key string) bool {
	if cache.Postgres != nil {
		_, err := cache.Postgres.ExecContext(ctx, `DELETE FROM manual_state WHERE scope='cache' AND key=$1`, key)
		return err == nil
	}
	_, err := cache.Del(ctx, key).Result()
	return err == nil
}
