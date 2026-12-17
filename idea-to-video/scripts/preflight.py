import argparse
import json
import math
import subprocess
from pathlib import Path


def probe(path, *, still=False):
    if not path.is_file():
        raise ValueError(f"找不到本地文件 {path}")
    frame_options = ["-count_frames", "-read_intervals", "%+#2"] if still else []
    result = subprocess.run(
        [
            "ffprobe", "-v", "error", "-protocol_whitelist", "file",
            *frame_options, "-show_entries",
            "format=format_name,duration:stream=codec_type,codec_name,width,height,duration,nb_read_frames:stream_disposition=attached_pic",
            "-of", "json", str(path.resolve()),
        ],
        capture_output=True, text=True, timeout=30, check=True,
    )
    metadata = json.loads(result.stdout)
    streams = metadata.get("streams", [])
    video = next((track for track in streams if track["codec_type"] == "video"
                  and not track.get("disposition", {}).get("attached_pic")), None)
    if not video or not video.get("width") or not video.get("height"):
        raise ValueError(f"{path.name} 没有可识别的画面")
    audio = next((track for track in streams if track["codec_type"] == "audio"), None)
    return video, audio, metadata.get("format", {})


def check_files(options):
    expected = options.seconds
    if options.timeline:
        source = options.timeline.read_text(encoding="utf-8").strip()
        payload = source.removeprefix("window.film =").strip().removesuffix(";")
        expected = float(json.loads(payload)["duration"])
    if expected is not None and (not math.isfinite(expected) or expected <= 0):
        raise ValueError("预期时长必须是正数")

    video, audio, container = probe(options.movie)
    if container.get("format_name") in {"image2", "jpeg_pipe", "png_pipe", "webp_pipe"}:
        raise ValueError("正片位置选中了图片")
    duration = float(video.get("duration") or container.get("duration") or 0)
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("无法读取有效的视频时长")
    print(f"{options.movie.name}  {video['width']}×{video['height']}  {duration:.2f} 秒  "
          f"{video['codec_name']}  {audio['codec_name'] if audio else '无音轨'}")
    if not audio and not options.silent:
        raise ValueError("缺少音轨，若为有意制作的无声片可用 --silent")
    if expected is None:
        print("未提供独立的预期时长，请核对正片版本。")
    elif abs(duration - expected) > 0.5:
        raise ValueError(f"时长与预期的 {expected:.2f} 秒不符，请检查是否选了片段或旧版")

    for ratio, filename in options.cover:
        across, down = map(int, ratio.split(":"))
        if min(across, down) <= 0:
            raise ValueError(f"封面比例无效 {ratio}")
        path = Path(filename)
        image, soundtrack, metadata = probe(path, still=True)
        if (metadata.get("format_name") not in {"image2", "jpeg_pipe", "png_pipe", "webp_pipe"}
                or image["codec_name"] not in {"mjpeg", "png", "webp"}
                or soundtrack or image.get("nb_read_frames") != "1"):
            raise ValueError(f"{path.name} 需要使用 JPEG、PNG 或 WebP 静态图片")
        width, height = image["width"], image["height"]
        if abs(width - height * across / down) > 1:
            raise ValueError(f"{path.name} 实际为 {width}×{height}，与 {ratio} 不符")
        print(f"{path.name}  {width}×{height}  {ratio}")


def main():
    parser = argparse.ArgumentParser(description="只读检查本地正片与封面，不上传文件")
    parser.add_argument("movie", type=Path)
    duration = parser.add_mutually_exclusive_group()
    duration.add_argument("--timeline", type=Path, help="定稿的 timing.js 或含 duration 的 JSON")
    duration.add_argument("--seconds", type=float, help="定稿时长，允许相差 0.5 秒")
    parser.add_argument("--cover", nargs=2, action="append", default=[], metavar=("比例", "文件"))
    parser.add_argument("--silent", action="store_true", help="允许无音轨视频")
    try:
        check_files(parser.parse_args())
    except (OSError, KeyError, ValueError, TypeError, subprocess.SubprocessError) as error:
        parser.exit(1, f"检查未通过，{error}\n")


if __name__ == "__main__":
    main()
