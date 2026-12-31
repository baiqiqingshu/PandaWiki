"""Read one authorized manual request from stdin; never follow redirects."""

import argparse
import http.client
import json
import os
import sys
from urllib.parse import urlsplit


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["libraries", "list", "search", "context", "image"])
    action = parser.parse_args().action
    site = urlsplit(os.environ["PANDA_AGENT_SITE"])
    if (site.scheme != "https" or not site.hostname or site.username is not None
            or site.path not in ("", "/") or site.query or site.fragment):
        sys.exit("请配置可信的内网 HTTPS 原点")
    payload = json.loads(sys.stdin.buffer.read(8193))
    if not isinstance(payload, dict):
        sys.exit("输入必须是 JSON 对象")
    headers = {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + os.environ["PANDA_AGENT_TOKEN"],
        "X-KB-ID": os.environ["PANDA_AGENT_KB_ID"],
    }
    conn = http.client.HTTPSConnection(site.hostname, site.port, timeout=30)
    try:
        conn.request("POST", "/share/v1/agent/" + action,
                     json.dumps(payload, ensure_ascii=False).encode(), headers)
        response = conn.getresponse()
        if response.status != 200:
            sys.exit(f"手册请求失败 HTTP {response.status}")
        mime = response.headers.get_content_type()
        if action == "image":
            if mime not in {"image/png", "image/jpeg", "image/gif", "image/webp"}:
                sys.exit("图片响应异常")
            sys.stdout.buffer.write(response.read())
        else:
            result = json.load(response)
            if not isinstance(result, dict) or result.get("success") is not True:
                sys.exit("手册响应异常")
            print(json.dumps(result["data"], ensure_ascii=False))
    finally:
        conn.close()


if __name__ == "__main__":
    try:
        main()
    except (KeyError, ValueError, OSError, http.client.HTTPException):
        sys.exit("手册请求失败，请核对配置、输入和服务状态")
