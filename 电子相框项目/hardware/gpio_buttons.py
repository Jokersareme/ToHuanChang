#!/usr/bin/env python3
"""树莓派三按键桥接：GPIO17 上一张、GPIO27 播放/暂停、GPIO22 下一张。

仅在树莓派上安装 gpiozero 后运行。按键另一端接 GND，使用 BCM 编号和内部上拉。
本脚本不直接执行关机；安全关机由网页确认及系统权限另行控制。
"""

from __future__ import annotations

import base64
import json
import os
from urllib import request

from gpiozero import Button
from signal import pause

APP_URL = os.getenv("FRAME_APP_URL", "http://127.0.0.1:7100").rstrip("/")
APP_USER = os.getenv("FRAME_APP_USER", "")
APP_PASSWORD = os.getenv("FRAME_APP_PASSWORD", "")


def send(action: str) -> None:
    body = json.dumps({"action": action}).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if APP_USER:
        credential = base64.b64encode(f"{APP_USER}:{APP_PASSWORD}".encode()).decode()
        headers["Authorization"] = f"Basic {credential}"
    api_request = request.Request(
        f"{APP_URL}/api/playback/command", data=body, headers=headers, method="POST"
    )
    try:
        with request.urlopen(api_request, timeout=2) as response:
            response.read()
        print(f"按键命令已执行：{action}", flush=True)
    except Exception as error:  # 保持按键服务运行，等待下一次操作或网络恢复。
        print(f"按键命令失败：{action}：{error}", flush=True)


previous = Button(17, pull_up=True, bounce_time=0.05)
play_pause = Button(27, pull_up=True, bounce_time=0.05)
next_photo = Button(22, pull_up=True, bounce_time=0.05)

previous.when_pressed = lambda: send("previous")
play_pause.when_pressed = lambda: send("toggle")
next_photo.when_pressed = lambda: send("next")

print("GPIO 按键服务已启动：17=上一张，27=播放/暂停，22=下一张", flush=True)
pause()
