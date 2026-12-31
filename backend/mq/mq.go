package mq

import (
	"context"
	"fmt"

	"github.com/google/wire"

	"github.com/chaitin/panda-wiki/config"
	"github.com/chaitin/panda-wiki/log"
	"github.com/chaitin/panda-wiki/mq/nats"
	"github.com/chaitin/panda-wiki/mq/types"
)

// Message represents a generic message that can be from either Kafka or NATS
type Message interface {
	GetData() []byte
	GetTopic() string
}

type MQConsumer interface {
	StartConsumerHandlers(ctx context.Context) error
	RegisterHandler(topic string, handler func(ctx context.Context, msg types.Message) error) error
	Close() error
}

type MQProducer interface {
	Produce(ctx context.Context, topic string, key string, value []byte) error
}

// Disabled queues reject accidental new work rather than acknowledging lost jobs.
type disabledQueue struct{}

func (disabledQueue) Produce(context.Context, string, string, []byte) error {
	return fmt.Errorf("message production disabled in manual mode")
}

func (disabledQueue) RegisterHandler(string, func(context.Context, types.Message) error) error {
	return fmt.Errorf("subscriptions disabled in manual mode")
}

func (disabledQueue) StartConsumerHandlers(context.Context) error { return nil }
func (disabledQueue) Close() error                                { return nil }

func NewMQConsumer(cfg *config.Config, logger *log.Logger) (MQConsumer, error) {
	if config.IsManualMode() {
		return disabledQueue{}, nil
	}
	if cfg.MQ.Type == "nats" {
		return nats.NewMQConsumer(logger, cfg)
	}
	return nil, fmt.Errorf("invalid mq type: %s", cfg.MQ.Type)
}

func NewMQProducer(cfg *config.Config, logger *log.Logger) (MQProducer, error) {
	if config.IsManualMode() {
		return disabledQueue{}, nil
	}
	if cfg.MQ.Type == "nats" {
		return nats.NewMQProducer(cfg, logger)
	}
	return nil, fmt.Errorf("invalid mq type: %s", cfg.MQ.Type)
}

var ProviderSet = wire.NewSet(NewMQConsumer, NewMQProducer)
