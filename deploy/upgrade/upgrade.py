"""Linux 单机 Compose 升级控制器。没有经过演练的发行策略时只允许预检。"""

import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile


PACKAGE = Path(__file__).resolve().parent
STATE = Path("/var/lib/pandawiki-upgrade")
PENDING = STATE / "pending"
APP = "panda-wiki"
PG = APP + "-postgres"
STORES = ("postgres", "minio", "redis", "nats")
DIGEST = r"sha256:[0-9a-f]{64}"
# 仅发行时纳入通过副本演练的 (源镜像 ID, SQL 版本, Go 名称元组) → 包内适配器。
# 不接受用户传入的 hook、环境开关或仅凭版本号强制升级。
SUPPORTED = {}


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def run(*args, output=subprocess.PIPE, directory=None):
    p = subprocess.run(args, stdout=output, stderr=subprocess.DEVNULL, cwd=directory)
    require(p.returncode == 0, f"{args[0]} {args[1]} 失败")
    return p.stdout


def inspect(name):
    return json.loads(run("docker", "inspect", "--type", "container", name))[0]


def inventory(root):
    images, mounts = {}, {}
    for service in ("", *STORES):
        name = APP if not service else f"{APP}-{service}"
        info = inspect(name)
        labels = info["Config"]["Labels"]
        state = info["State"]
        require(state["Status"] == "running" and
                ("Health" not in state or state["Health"]["Status"] == "healthy")
                and labels["com.docker.compose.service"] == name
                and labels["com.docker.compose.project.working_dir"] == str(root),
                f"{name} 身份或状态不符")
        image = info["Image"]
        require(re.fullmatch(DIGEST, image) and
                json.loads(run("docker", "image", "inspect", image))[0]["Id"] == image,
                f"{name} 缺少可保存的原镜像")
        images[name] = image
        if service:
            mount, = info["Mounts"]
            source = root / "data" / service
            dest = "/var/lib/postgresql/data" if service == "postgres" else "/data"
            require(mount["Type"] == "bind" and mount["Destination"] == dest
                    and mount["Source"] == str(source.resolve(strict=True))
                    and source.is_dir() and any(source.iterdir()), f"{name} 挂载异常")
            mounts[name] = mount["Source"]

    query = """
      SELECT json_build_object(
        'cluster',(SELECT system_identifier::text FROM pg_control_system()),
        'db',current_database(),'major',current_setting('server_version_num')::int/10000,
        'sql',version,'dirty',dirty,
        'go',(SELECT json_agg(name ORDER BY name COLLATE "C") FROM public.migrations),
        'sites',(SELECT json_agg(id ORDER BY id) FROM public.knowledge_bases))
      FROM public.schema_migrations
    """
    db = json.loads(run("docker", "exec", PG, "psql", "-XAtw", "-v", "ON_ERROR_STOP=1",
                        "-U", APP, "-d", APP, "-c", query))
    require(db["dirty"] is False and db["sites"] and db["go"] and db["major"] == 17,
            "迁移未完成、空站、缺少 Go 记录或 PG 主版本不支持")
    return dict(images=images, mounts=mounts, db=db, root=str(root))


def checksum(path):
    with path.open("rb") as f:
        h = hashlib.sha256()
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
        return h.hexdigest()


def save(path, *args):
    with path.open("xb") as f:
        run(*args, output=f)
        f.flush()
        os.fsync(f.fileno())
    require(path.stat().st_size, f"{path.name} 为空")


def backup(root, work, source):
    for name in (".env", "docker-compose.yml"):
        shutil.copyfile(root / name, work / name)
    run("docker", "cp", APP + ":/etc/nginx/ssl", str(work / "ssl"))
    save(work / "original.tar", "docker", "image", "save", *source["images"].values())
    save(work / "db.dump", "docker", "exec", PG, "pg_dump", "-Fc", "-w", "-U", APP, APP)
    with (work / "db.dump").open("rb") as f:
        subprocess.run(["docker", "exec", "-i", PG, "pg_restore", "--list"],
                       stdin=f, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    files = [p for p in work.rglob("*") if p.is_file()]
    hashes = {str(p.relative_to(work)): checksum(p) for p in files}
    (work / "backup.json").write_text(json.dumps(hashes))
    return hashes


def upgrade(root):
    require(not PENDING.exists(), "上次停写未闭环，禁止重试，请人工核对 pending")
    for name in (".env", "docker-compose.yml"):
        require((root / name).is_file() and (root / name).stat().st_size, f"缺少 {name}")
    run("sha256sum", "--strict", "--check", "SHA256SUMS", directory=PACKAGE)
    target = json.loads((PACKAGE / "manifest.json").read_text())
    require(re.fullmatch(r"[0-9a-f]{40}", target["sha"])
            and re.fullmatch(r"ghcr.io/[\w.-]+/panda-wiki@" + DIGEST, target["ref"])
            and re.fullmatch(DIGEST, target["id"]), "目标身份无效")
    source = inventory(root)
    db = source["db"]
    key = (source["images"][APP], db["sql"], tuple(db["go"]))
    print(f"源镜像/SQL/Go: {key!r}; 目标: {target['ref']}", flush=True)
    require(key in SUPPORTED, "没有匹配的已演练升级及恢复策略，未停写")
    adapter = PACKAGE / SUPPORTED[key]
    work = Path(tempfile.mkdtemp(dir=STATE))
    (work / "source.json").write_text(json.dumps(source))
    print(f"恢复点目录: {work}", flush=True)

    def step(name, *checks):
        print(name, flush=True)
        evidence = json.loads(run(str(adapter), name, str(work), str(PACKAGE)))
        require(evidence["step"] == name and evidence["run"] == work.name
                and all(evidence[c] is True for c in checks), f"{name} 证据不足")

    step("preflight", "identity", "objects", "permissions", "capacity", "dependencies",
         "replica_rehearsal", "startup_safe", "hosts", "rollback", "maintenance_window")
    run("docker", "image", "load", "-i", str(PACKAGE / "image.tar"))
    image = json.loads(run("docker", "image", "inspect", target["id"]))[0]
    require(image["Id"] == target["id"] and image["Os"] == "linux"
            and image["Architecture"] == "amd64"
            and image["Config"]["Labels"]["org.opencontainers.image.revision"] == target["sha"],
            "候选镜像不匹配")
    step("prepare", "object_seed", "baseline", "old_assets")
    require(inventory(root) == source, "预检期间源环境改变")

    def mark(phase):
        tmp = work / "phase.tmp"
        tmp.write_text(f"{work.name} {phase}\n")
        tmp.replace(PENDING)
        os.sync()

    def verify(where):
        step(where, "fenced", "identity", "drafts", "versions", "snapshots", "permissions",
             "credentials", "settings", "files", "widget_matrix", "deep_links", "search")

    mark("fencing")
    changed = False
    try:
        step("freeze", "all_writers_fenced", "consumers_stopped", "drained", "final_baseline")
        step("snapshot", "objects", "redis", "nats", "secrets", "certificates")
        hashes = backup(root, work, source)
        step("rehearse", "isolated_restore", "data_equal", "old_boot", "fenced")
        require(all(checksum(work / p) == h for p, h in hashes.items()), "恢复点被修改")
        mark("migrating")
        changed = True
        step("migrate", "exclusive", "checkpoints", "sql_clean", "go_results", "fenced")
        step("internal", "app_only", "digest", "no_init", "fenced")
        verify("verify_internal")
        step("route", "original_urls", "old_chunks", "fenced")
        verify("verify_external")
    except BaseException:
        mark("recovering")
        if changed:
            step("isolate", "fenced", "no_new_writes", "preserved")
            step("restore", "isolated_restore", "old_digest", "fenced")
            verify("verify_restored")
            step("route_old", "restored_copy", "fenced")
        else:
            step("cancel", "original_intact", "fenced")
        verify("verify_old")
        mark("opening_old")
        step("open_old", "old_only", "writable")
        PENDING.unlink()
        print("升级失败，已恢复原服务", file=sys.stderr)
        raise

    # 放写请求一旦发出，超时也可能已有新写入，绝不再回灌旧恢复点。
    mark("opening_new")
    step("open_new", "new_only", "writable")
    PENDING.unlink()
    print("升级完成，已保留原镜像与恢复点")


def interrupt(*_):
    raise InterruptedError("升级中断")


if __name__ == "__main__":
    os.umask(0o077)
    try:
        require(os.geteuid() == 0 and len(sys.argv) == 2, "需要 root 和唯一的原部署目录参数")
        STATE.mkdir(mode=0o700, exist_ok=True)
        require(STATE.stat().st_uid == 0 and not STATE.is_symlink()
                and not STATE.stat().st_mode & 0o077, "恢复点目录必须是 root 私有目录")
        with (STATE / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            signal.signal(signal.SIGTERM, interrupt)
            signal.signal(signal.SIGHUP, interrupt)
            upgrade(Path(sys.argv[1]).resolve(strict=True))
    except BaseException as err:
        print("升级阻断:", err if isinstance(err, RuntimeError) else type(err).__name__,
              file=sys.stderr)
        if PENDING.exists():
            print("告警：状态未确认！立即核查停写并保全现场，禁止覆盖或自动重试。", file=sys.stderr)
        sys.exit(1)
