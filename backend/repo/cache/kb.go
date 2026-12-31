package cache

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/chaitin/panda-wiki/domain"
	"github.com/chaitin/panda-wiki/store/cache"
	"github.com/redis/go-redis/v9"
)

type KBRepo struct {
	cache *cache.Cache
}

func NewKBRepo(cache *cache.Cache) *KBRepo {
	return &KBRepo{cache: cache}
}

func (r *KBRepo) GetKB(ctx context.Context, kbID string) (*domain.KnowledgeBase, error) {
	if r.cache.Postgres != nil {
		return nil, nil
	}
	kbStr, err := r.cache.Get(ctx, kbID).Result()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, nil
		}
		return nil, err
	}
	if kbStr == "" {
		return nil, nil
	}

	var kb domain.KnowledgeBase
	err = json.Unmarshal([]byte(kbStr), &kb)
	if err != nil {
		return nil, err
	}
	return &kb, nil
}

func (r *KBRepo) SetKB(ctx context.Context, kbID string, kb *domain.KnowledgeBase) error {
	if r.cache.Postgres != nil {
		return nil
	}
	kbStr, err := json.Marshal(kb)
	if err != nil {
		return err
	}
	return r.cache.Set(ctx, kbID, kbStr, 0).Err()
}

func (r *KBRepo) DeleteKB(ctx context.Context, kbID string) error {
	if r.cache.Postgres != nil {
		return nil
	}
	return r.cache.Del(ctx, kbID).Err()
}

func (r *KBRepo) ClearSession(ctx context.Context) error {
	if r.cache.Postgres != nil {
		_, err := r.cache.Postgres.ExecContext(ctx, `DELETE FROM manual_state WHERE scope='session'`)
		return err
	}
	return r.cache.DeleteKeysWithPrefix(ctx, "session_")
}
