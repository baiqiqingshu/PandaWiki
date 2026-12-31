"""离线演练机专用；只读取备份，不调用生产控制器或 Compose。"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time


PACKAGE = Path(__file__).resolve().parent
LABEL = "pandawiki.offline-rehearsal"
HOST = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]*")
LEGACY_GO = [
    "0001_migrate_node_version", "0002_create_bot_auth", "0003_fix_group_ids",
    "0004_update_node_status_unreleased", "0005_create_first_navs",
]
# 手册模式不执行、也不补记机器人和向量迁移。
MANUAL_GO = [LEGACY_GO[0], *LEGACY_GO[3:]]
TABLES = (
    "knowledge_bases", "users", "kb_users", "auths", "auth_configs", "auth_groups",
    "node_auth_groups", "api_tokens", "apps", "settings", "system_settings", "nodes",
    "node_releases", "kb_releases", "kb_release_node_releases", "node_release_backup",
    "navs", "nav_releases",
)


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def docker(*args, env=None, stdin=None, timeout=3600, output=subprocess.PIPE):
    # 不继承远端 context、代理、Compose 变量或源 .env；凭据不放入命令行。
    result = subprocess.run(
        ["docker", "--host=unix:///var/run/docker.sock", *args],
        env={"PATH": os.defpath + ":/usr/local/bin", "HOME": str(REPORT), **(env or {})},
        stdin=stdin or subprocess.DEVNULL, stdout=output,
        stderr=subprocess.DEVNULL, timeout=timeout,
    )
    require(result.returncode == 0, f"docker {args[0]} 失败，退出码 {result.returncode}")
    return (result.stdout or b"").decode().strip()


def record(stage, **values):
    with (REPORT / "events.jsonl").open("a") as f:
        print(json.dumps(dict(time=int(time.time()), stage=stage, **values)), file=f)
    print(stage, flush=True)


def wait(probe):
    for _ in range(60):
        try:
            probe()
            return
        except (RuntimeError, subprocess.TimeoutExpired):
            time.sleep(2)
    raise RuntimeError("服务就绪或应用探测超时")


def source_settings(path):
    # 不 source 文件，不传递生产连接地址或数据库、对象存储密码。
    settings = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, sep, value = line.partition("=")
        key, value = key.strip(), value.strip()
        require(sep and re.fullmatch(r"\w+", key), "仅支持简单 KEY=VALUE 的源配置")
        if key not in ("S3_BUCKET", "S3_PREFIX", "WIKI_SITE_PORTS", "JWT_SECRET", "ADMIN_HOST"):
            continue
        require(key not in settings, "源配置存在重复项")
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        require("$" not in value and "\\" not in value, "不支持插值或转义的配置")
        settings[key] = value
    settings.setdefault("S3_BUCKET", "static-file")
    settings.setdefault("S3_PREFIX", "")
    settings["WIKI_SITE_PORTS"] = settings.get("WIKI_SITE_PORTS") or "8005,8006,8007"
    admin_host = settings.get("ADMIN_HOST", "").strip() or "localhost"
    require(HOST.fullmatch(admin_host), "无效 ADMIN_HOST，仅支持不带端口的域名或 IPv4")
    require(ARGS.admin_host is None or ARGS.admin_host.lower() == admin_host.lower(),
            "--admin-host 与源 ADMIN_HOST 不符（缺省 localhost）")
    settings["ADMIN_HOST"] = admin_host
    require(settings.get("JWT_SECRET", "").strip(), "缺少源 JWT_SECRET")
    require(re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]", settings["S3_BUCKET"]),
            "无效桶名")
    prefix = settings["S3_PREFIX"].strip("/")
    require(re.fullmatch(r"[\w./-]*", prefix) and ".." not in prefix.split("/"), "无效前缀")
    settings["S3_PREFIX"] = prefix
    ports = [p.strip() for p in settings["WIKI_SITE_PORTS"].split(",")]
    require(all(re.fullmatch(r"[1-9][0-9]{0,4}", p) and int(p) <= 65535 for p in ports)
            and len(set(ports)) == len(ports) and not {"80", "3010", "8000"}.intersection(ports)
            and str(ARGS.port) in ports, "站点端口与源配置不符")
    settings["WIKI_SITE_PORTS"] = ",".join(ports)
    return settings


def check_image(image):
    require(re.fullmatch(r"sha256:[a-f0-9]{64}", image), "仅接受完整本地镜像 ID")
    info, = json.loads(docker("image", "inspect", image))
    require(info["Id"] == image and info["Os"] == "linux"
            and info["Architecture"] == "amd64", "镜像身份或平台不匹配")
    return info


class Replica:
    def __init__(self, branch, settings):
        self.name = "pw-drill-" + secrets.token_hex(12) + "-" + branch
        self.branch = branch
        self.env = dict(settings, MANUAL_MODE="true", RAG_PROVIDER="fts",
                        S3_ENDPOINT="panda-wiki-minio:9000", S3_SECURE="false",
                        S3_CREATE_BUCKET="false", S3_ACCESS_KEY="s3panda-wiki",
                        S3_SECRET_KEY=secrets.token_hex(24), SENTRY_ENABLED="false",
                        ADMIN_PASSWORD="", MIGRATION_PG_DSN="", CADDY_API="",
                        REDIS_ADDR="panda-wiki-redis:6379",
                        MQ_NATS_SERVER="nats://panda-wiki-nats:4222")
        self.password = secrets.token_hex(24)
        self.env["PG_DSN"] = (
            f"host=panda-wiki-postgres user=panda-wiki password={self.password} "
            "dbname=panda-wiki port=5432 sslmode=disable TimeZone=Asia/Shanghai connect_timeout=10"
        )
        self.log("creating", name=self.name)
        self.network = docker("network", "create", "--internal", "--driver", "bridge",
                              "--opt", "com.docker.network.bridge.gateway_mode_ipv4=isolated",
                              "--label", LABEL, self.name)
        network, = json.loads(docker("network", "inspect", self.network))
        require(network["Internal"] and not network["Containers"]
                and network["Options"]["com.docker.network.bridge.gateway_mode_ipv4"] == "isolated",
                "隔离网络核验失败")

    def log(self, stage, **values):
        record(self.branch + ":" + stage, **values)

    def create(self, service, image, *cmd, env=None, volume=None):
        options = ["--name", self.name + "-" + service, "--label", LABEL,
                   "--network", self.name, "--network-alias", "panda-wiki-" + service,
                   "--dns", "127.0.0.1", "--security-opt", "no-new-privileges"]
        if volume:
            # Docker 分配随机卷名，不接收外部卷名或宿主机挂载路径。
            name = docker("volume", "create", "--label", LABEL + "=" + self.name)
            options.extend(["--mount", f"type=volume,src={name},dst={volume},volume-nocopy"])
            self.log("volume", service=service, volume=name)
        for key in env or {}:
            options.extend(["-e", key])
        cid = docker("create", "--pull=never", *options, image, *cmd, env=env)
        self.log("created", service=service, container=cid)
        return cid

    def sql(self, query):
        return docker("exec", self.pg, "psql", "-XAtw", "-U", "panda-wiki", "-d", "panda-wiki",
                      "-v", "ON_ERROR_STOP=1", "-c", query)

    def restore(self):
        self.pg = self.create("postgres", ARGS.pg_image, volume="/var/lib/postgresql/data",
                              env=dict(POSTGRES_USER="panda-wiki", POSTGRES_DB="panda-wiki",
                                       POSTGRES_PASSWORD=self.password))
        self.store = self.create("minio", ARGS.minio_image, "server", "/data", volume="/data",
                                 env=dict(MINIO_ROOT_USER=self.env["S3_ACCESS_KEY"],
                                          MINIO_ROOT_PASSWORD=self.env["S3_SECRET_KEY"],
                                          MC_HOST_drill="http://s3panda-wiki:" +
                                          self.env["S3_SECRET_KEY"] + "@127.0.0.1:9000"))
        self.log("copying-minio")
        docker("cp", str(ARGS.backup / "minio") + "/.", self.store + ":/data/")
        docker("start", self.pg, self.store)
        wait(lambda: docker("exec", self.pg, "pg_isready", "-h", "127.0.0.1",
                            "-U", "panda-wiki", "-d", "panda-wiki", timeout=5))
        require(self.sql("SHOW server_version_num").startswith("17"), "不是 PG17")
        wait(lambda: docker("exec", self.store, "mc", "ready", "drill", timeout=5))
        self.log("restoring-dump")
        with (ARGS.backup / "db.dump").open("rb") as dump:
            docker("exec", "-i", self.pg, "pg_restore", "--exit-on-error", "--no-owner",
                   "--no-acl", "--single-transaction", "-U", "panda-wiki", "-d", "panda-wiki",
                   stdin=dump)
        require(self.sql("SELECT count(*) FROM public.knowledge_bases WHERE id = "
                         f"'{ARGS.kb}'") == "1", "目标知识库不存在")
        return self.assets("restored")

    def objects(self):
        root = ("drill/" + self.env["S3_BUCKET"] + "/" + self.env["S3_PREFIX"]).rstrip("/") + "/"
        listing = docker("exec", self.store, "mc", "ls", "--recursive", "--json", root)
        objects = {}
        for line in listing.splitlines():
            item = json.loads(line)
            key = item["key"]
            require(item["status"] == "success" and item["type"] == "file"
                    and key and key not in objects and ".." not in key.split("/"),
                    "无法确认对象清单")
            # mc ls 的 ETag 不作为内容摘要；逐个读取内容并检查命令退出状态。
            with tempfile.TemporaryFile(dir=REPORT) as data:
                docker("exec", self.store, "mc", "cat", root + key, output=data)
                require(data.tell() == item["size"], "对象长度不匹配")
                data.seek(0)
                digest = hashlib.sha256()
                for block in iter(lambda: data.read(1024 * 1024), b""):
                    digest.update(block)
            objects[key] = [item["size"], digest.hexdigest()]
        require(objects, "备份桶或前缀为空")
        return [len(objects), hashlib.sha256(json.dumps(objects, sort_keys=True).encode()).hexdigest()]

    def assets(self, stage):
        version = self.sql("SELECT version FROM public.schema_migrations WHERE NOT dirty")
        require(version.isdecimal() and self.sql("SELECT count(*) FROM public.schema_migrations")
                == "1", "SQL 版本异常或 dirty")
        require(version in ("40", "41"), "演练仅支持 SQL 000040 或 000041")
        go = self.sql("SELECT name FROM public.migrations ORDER BY id").splitlines()
        require(go == LEGACY_GO or (version == "41" and go == MANUAL_GO),
                "源库须已按顺序完成历史 Go 迁移，演练不补跑或补记")
        result = {}
        for table in TABLES:
            # 逐行按完整 JSONB 内容哈希，再按固定顺序聚合；只记录计数及摘要。
            value = self.sql(f"""
                SELECT count(*), encode(sha256(convert_to(coalesce(
                    string_agg(h, '' ORDER BY h COLLATE "C"), ''), 'UTF8')), 'hex')
                FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') h
                      FROM public.{table} t) rows_to_check
            """)
            count, digest = value.split("|")
            result[table] = [int(count), digest]
        require(all(result[t][0] for t in ("users", "knowledge_bases", "apps", "nodes")),
                "关键表为空")
        result["objects"] = self.objects()
        self.log(stage, sql=int(version), go=go, assets=result)
        return go, result

    def exercise(self, image, baseline):
        if self.branch == "candidate":
            for action, command in (("migrate", ["migrate"]), ("check", ["migrate", "--check"])):
                self.log(action)
                cid = self.create(action, image, *command, env=self.env)
                docker("start", cid)
                require(docker("wait", cid) == "0", f"{action} 非零退出")
                self.log(action + "-exited", code=0)
            require(self.assets("after-check") == baseline, "迁移后关键资产差异")
        elif ARGS.redis_image:
            docker("start", self.create("redis", ARGS.redis_image, volume="/data"),
                   self.create("nats", ARGS.nats_image, "--jetstream", "--store_dir=/data",
                               volume="/data"))
        app = self.create("app", image, env=self.env)
        docker("start", app)
        self.log("probing")
        def probe():
            result = docker("exec", app, "node", "-e", PROBE, self.env["ADMIN_HOST"], ARGS.host,
                            str(ARGS.port), ARGS.kb, timeout=15)
            require(result == "verified", "应用探测未完成")
        wait(probe)
        time.sleep(6)
        probe()
        require(self.assets("after-start") == baseline, "启动后关键资产差异")
        self.log("probed", image=image, admin_host=self.env["ADMIN_HOST"],
                 site_host=ARGS.host, port=ARGS.port, kb=ARGS.kb)


PROBE = """
const http = require('node:http');
const [adminHost, siteHost, port, kb] = process.argv.slice(1);
function get(host, port, path) {
  return new Promise((resolve, reject) => {
    http.get({hostname: '127.0.0.1', port, path, headers: {Host: `${host}:${port}`},
              signal: AbortSignal.timeout(4000)}, r => {
      if (r.statusCode !== 200) return reject(Error('status'));
      let text = '';
      r.setEncoding('utf8');
      r.on('data', s => text += s);
      r.on('end', () => resolve({headers: r.headers, text}));
      r.on('error', reject);
    }).on('error', reject);
  });
}
(async () => {
  if (!(await get(adminHost, 80, '/')).text.includes('<html')) throw Error('admin');
  const r = await get(siteHost, port, '/share/v1/resolve');
  if (r.headers['x-kb-id'] !== kb || JSON.parse(r.text).kb_id !== kb) throw Error('kb');
  const js = await get(siteHost, port, '/widget-bot.js');
  if (!/javascript/.test(js.headers['content-type']) || !js.text.includes('widget')) throw Error('js');
  console.log('verified');
})().catch(() => process.exit(1));
"""


def main():
    require(ARGS.offline_lab and HOST.fullmatch(ARGS.host) and ARGS.host != "0.0.0.0"
            and re.fullmatch(r"[a-zA-Z0-9_-]+", ARGS.kb), "仅允许离线演练机和明确站点")
    require(bool(ARGS.redis_image) == bool(ARGS.nats_image), "旧版 Redis/NATS 镜像需同时指定")
    require(ARGS.backup.is_absolute() and (ARGS.backup / "minio/.minio.sys").is_dir()
            and (ARGS.backup / "db.dump").is_file(), "需要绝对路径和完整一致备份")
    for path in ARGS.backup.rglob("*"):
        require(not path.is_symlink() and (path.is_file() or path.is_dir()), "备份含链接或特殊文件")
    settings = source_settings(ARGS.backup / ".env")
    subprocess.run(["sha256sum", "--strict", "--check", "SHA256SUMS"], cwd=PACKAGE,
                   stdout=subprocess.DEVNULL, check=True)
    manifest = json.loads((PACKAGE / "manifest.json").read_text())
    require(re.fullmatch(r"[0-9a-f]{40}", manifest["sha"]) and
            re.fullmatch(r"ghcr.io/[\w.-]+/panda-wiki@sha256:[0-9a-f]{64}", manifest["ref"]),
            "候选包身份无效")
    require(int(docker("version", "--format", "{{.Server.Version}}").split(".")[0]) >= 28,
            "需要支持 isolated bridge 的 Docker Engine 28+")
    drills = set(docker("ps", "-aq", "--no-trunc", "--filter", "label=" + LABEL).splitlines())
    require(set(docker("ps", "-aq", "--no-trunc").splitlines()) <= drills,
            "检测到非演练容器，拒绝在共用 Docker 引擎演练")
    for image in (ARGS.pg_image, ARGS.minio_image, ARGS.old_image, ARGS.redis_image, ARGS.nats_image):
        if image:
            check_image(image)
    docker("image", "load", "-i", str(PACKAGE / "image.tar"))
    info = check_image(manifest["id"])
    require(info["Config"].get("Entrypoint") == ["/app/entrypoint.sh"] and not info["Config"].get("Cmd"),
            "候选镜像必须使用无默认命令的 /app/entrypoint.sh")
    require(info["Config"]["Labels"]["org.opencontainers.image.revision"] == manifest["sha"],
            "候选提交与镜像不匹配")
    record("images", candidate=manifest, old=ARGS.old_image, pg=ARGS.pg_image,
           minio=ARGS.minio_image, redis=ARGS.redis_image, nats=ARGS.nats_image)
    baselines = []
    failed = False
    for branch, image in (("candidate", manifest["id"]), ("old", ARGS.old_image)):
        try:
            replica = Replica(branch, settings)
            baseline = replica.restore()
            baselines.append(baseline)
            replica.exercise(image, baseline)
        except Exception as exc:
            failed = True
            record(branch + ":blocked", error=str(exc) if isinstance(exc, RuntimeError)
                   else type(exc).__name__)
    require(len(baselines) == 2 and baselines[0] == baselines[1], "两份独立恢复基线未确认一致")
    require(not failed, "至少一条演练路径未通过，请核对事件文件")
    record("offline-probes-complete")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline-lab", action="store_true", required=True)
    parser.add_argument("--backup", type=Path, required=True)
    for option in ("old-image", "pg-image", "minio-image", "kb"):
        parser.add_argument("--" + option, required=True)
    parser.add_argument("--host", "--site-host", required=True, help="阅读站点 Host")
    parser.add_argument("--admin-host", help="核对源 ADMIN_HOST，不覆盖配置")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--redis-image")
    parser.add_argument("--nats-image")
    ARGS = parser.parse_args()
    os.umask(0o077)
    REPORT = Path(tempfile.mkdtemp(prefix="pw-evidence-", dir=Path.cwd()))
    print(f"演练日志: {REPORT}/events.jsonl", flush=True)
    try:
        main()
    except Exception as error:
        record("blocked", error=str(error) if isinstance(error, RuntimeError) else type(error).__name__)
        sys.exit(1)
