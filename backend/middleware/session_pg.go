package middleware

import (
	"bytes"
	"database/sql"
	"encoding/gob"
	"errors"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/securecookie"
	"github.com/gorilla/sessions"

	"github.com/chaitin/panda-wiki/store/cache"
)

const sessionLifetime = 30 * 86400

type pgSessionStore struct {
	cache *cache.Cache
	codec *securecookie.SecureCookie
}

func (s *pgSessionStore) Get(r *http.Request, name string) (*sessions.Session, error) {
	return sessions.GetRegistry(r).Get(s, name)
}

func (s *pgSessionStore) New(r *http.Request, name string) (*sessions.Session, error) {
	sess := sessions.NewSession(s, name)
	sess.IsNew = true
	sess.Options = &sessions.Options{Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: sessionLifetime}
	cookie, err := r.Cookie(name)
	if errors.Is(err, http.ErrNoCookie) {
		return sess, nil
	}
	if err != nil {
		return sess, err
	}
	var id string
	if err := s.codec.Decode(name, cookie.Value, &id); err != nil {
		// A stale Redis cookie must never supply an ID or values to a new login.
		var cookieErr securecookie.Error
		if errors.As(err, &cookieErr) && cookieErr.IsDecode() {
			return sess, nil
		}
		return sess, err
	}
	data, err := s.cache.ReadState(r.Context(), "session", id)
	if errors.Is(err, sql.ErrNoRows) {
		return sess, nil
	}
	if err != nil {
		return sess, err
	}
	// Keep the concrete uint type expected by enterprise reader authentication.
	if err := gob.NewDecoder(bytes.NewReader(data)).Decode(&sess.Values); err != nil {
		return sess, err
	}
	sess.ID, sess.IsNew = id, false
	return sess, nil
}

func (s *pgSessionStore) Save(r *http.Request, w http.ResponseWriter, sess *sessions.Session) error {
	options := *sess.Options
	options.SameSite = http.SameSiteLaxMode
	// Only the local nginx proxy normalizes the scheme from trusted gateways.
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	options.Secure = options.Secure || r.TLS != nil ||
		(net.ParseIP(host).IsLoopback() && strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https"))
	if options.MaxAge < 0 {
		if _, err := s.cache.Postgres.ExecContext(r.Context(),
			`DELETE FROM manual_state WHERE scope='session' AND key=$1`, sess.ID); err != nil {
			return err
		}
		http.SetCookie(w, sessions.NewCookie(sess.Name(), "", &options))
		return nil
	}
	if sess.ID == "" {
		sess.ID = uuid.NewString()
	}
	encoded, err := s.codec.Encode(sess.Name(), sess.ID)
	if err != nil {
		return err
	}
	var data bytes.Buffer
	if err := gob.NewEncoder(&data).Encode(sess.Values); err != nil {
		return err
	}
	seconds := options.MaxAge
	if seconds == 0 {
		seconds = sessionLifetime
	}
	if _, err := s.cache.WriteState(r.Context(), "session", sess.ID, data.Bytes(), time.Duration(seconds)*time.Second, false); err != nil {
		return err
	}
	http.SetCookie(w, sessions.NewCookie(sess.Name(), encoded, &options))
	return nil
}
