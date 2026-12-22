# handdraw-style-prompter

从仓库根目录安装，保留 `images/` 和 `skills/handdraw-style-prompter/`。在 `skills/handdraw-style-prompter/gallery/layouts.html` 中可查看四格起承转合（`SB-002`）和上下四格生活漫画（`SB-070`）。

- 来源 `yang0/handraw-style`
- 原始路径 `SKILL.md`
- 核对版本 `1.9.18`（`08746cb634eb58579081276c7864042ac4d074cc`）

## 安装到 Codex 用户层

```bash
python3 "${CODEX_HOME:-$HOME/.codex}/skills/.system/skill-installer/scripts/install-skill-from-github.py" \
  --repo yang0/handraw-style \
  --ref 08746cb634eb58579081276c7864042ac4d074cc \
  --path . --name handdraw-style-prompter
```
