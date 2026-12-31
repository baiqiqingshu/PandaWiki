package main

import (
	"context"

	"github.com/chaitin/panda-wiki/config"
)

func main() {
	if config.IsManualMode() {
		return
	}
	app, err := createApp()
	if err != nil {
		panic(err)
	}
	if err := app.MQConsumer.StartConsumerHandlers(context.Background()); err != nil {
		panic(err)
	}
	if err := app.MQConsumer.Close(); err != nil {
		panic(err)
	}
}
