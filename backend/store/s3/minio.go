package s3

import (
	"context"
	"crypto/x509"
	"fmt"
	"io"
	"io/fs"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"github.com/chaitin/panda-wiki/config"
	"github.com/chaitin/panda-wiki/domain"
)

type MinioClient struct {
	*minio.Client
	config *config.Config
	bucket string
	prefix string
}

func NewMinioClient(cfg *config.Config) (*MinioClient, error) {
	endpoint := cfg.S3.Endpoint
	accessKey := cfg.S3.AccessKey
	secretKey := cfg.S3.SecretKey

	manual := config.IsManualMode()
	bucket, prefix := domain.Bucket, ""
	opts := &minio.Options{}
	create := true
	if manual {
		if key := os.Getenv("S3_ACCESS_KEY"); key != "" {
			accessKey = key
		}
		if name := os.Getenv("S3_BUCKET"); name != "" {
			bucket = name
		}
		create = endpoint == "panda-wiki-minio:9000" && bucket == domain.Bucket
		if p := strings.Trim(os.Getenv("S3_PREFIX"), "/"); p != "" {
			if !validKey(p) {
				return nil, fmt.Errorf("invalid S3_PREFIX")
			}
			prefix = p + "/"
		}
		var err error
		if v := os.Getenv("S3_CREATE_BUCKET"); v != "" {
			create, err = strconv.ParseBool(v)
			if err != nil {
				return nil, fmt.Errorf("S3_CREATE_BUCKET: %w", err)
			}
		}
		if v := os.Getenv("S3_SECURE"); v != "" {
			opts.Secure, err = strconv.ParseBool(v)
			if err != nil {
				return nil, fmt.Errorf("S3_SECURE: %w", err)
			}
		}
		if file := os.Getenv("S3_CA_FILE"); file != "" {
			if !opts.Secure {
				return nil, fmt.Errorf("S3_CA_FILE requires S3_SECURE=true")
			}
			pem, err := os.ReadFile(file)
			if err != nil {
				return nil, fmt.Errorf("read S3_CA_FILE: %w", err)
			}
			roots, err := x509.SystemCertPool()
			if err != nil {
				return nil, fmt.Errorf("load system certificates: %w", err)
			}
			if !roots.AppendCertsFromPEM(pem) {
				return nil, fmt.Errorf("invalid S3_CA_FILE")
			}
			transport, err := minio.DefaultTransport(true)
			if err != nil {
				return nil, fmt.Errorf("create S3 transport: %w", err)
			}
			transport.TLSClientConfig.RootCAs = roots
			opts.Transport = transport
		}
	}
	opts.Creds = credentials.NewStaticV4(accessKey, secretKey, "")
	minioClient, err := minio.New(endpoint, opts)
	if err != nil {
		return nil, err
	}
	// check bucket
	client := &MinioClient{Client: minioClient, config: cfg, bucket: bucket, prefix: prefix}
	// Prefix-scoped credentials may not have permission to HEAD the bucket.
	if !create {
		return client, nil
	}
	exists, err := minioClient.BucketExists(context.Background(), bucket)
	if err != nil {
		return nil, err
	}
	if !exists {
		err = minioClient.MakeBucket(context.Background(), bucket, minio.MakeBucketOptions{
			Region: "us-east-1",
		})
		if err != nil {
			return nil, fmt.Errorf("make bucket: %w", err)
		}
		if manual {
			return client, nil
		}
		err = minioClient.SetBucketPolicy(context.Background(), bucket, `{
			"Version": "2012-10-17",
			"Statement": [
				{
					"Action": ["s3:GetObject"],
					"Effect": "Allow",
					"Principal": "*",
					"Resource": ["arn:aws:s3:::static-file/*"],
					"Sid": "PublicRead"
				}
			]
		}`)
		if err != nil {
			return nil, fmt.Errorf("set bucket policy: %w", err)
		}
	}
	return client, nil
}

func validKey(key string) bool {
	return key != "." && fs.ValidPath(key) && !strings.ContainsAny(key, "\\\x00\r\n")
}

// Keep legacy keys in documents, uploads and offline packages independent of storage layout.
func (c *MinioClient) PutObject(ctx context.Context, bucket, key string, reader io.Reader, size int64, opts minio.PutObjectOptions) (minio.UploadInfo, error) {
	if bucket != domain.Bucket || !validKey(key) {
		return minio.UploadInfo{}, fmt.Errorf("invalid storage path")
	}
	info, err := c.Client.PutObject(ctx, c.bucket, c.prefix+key, reader, size, opts)
	if err == nil {
		info.Bucket, info.Key = bucket, key
	}
	return info, err
}

func (c *MinioClient) GetObject(ctx context.Context, bucket, key string, opts minio.GetObjectOptions) (*minio.Object, error) {
	if bucket != domain.Bucket || !validKey(key) {
		return nil, fmt.Errorf("invalid storage path")
	}
	return c.Client.GetObject(ctx, c.bucket, c.prefix+key, opts)
}

// sign url
func (c *MinioClient) SignURL(ctx context.Context, bucket, object string, expires time.Duration) (string, error) {
	if config.IsManualMode() {
		return "", fmt.Errorf("direct storage URLs are disabled in manual mode")
	}
	url, err := c.PresignedGetObject(ctx, bucket, object, expires, nil)
	if err != nil {
		return "", err
	}
	return url.String(), nil
}
