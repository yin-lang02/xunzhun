# XUNZHUN 寻准 — FPS 游戏个人灵敏度测试与 3D 第一人称靶场

**XUNZHUN（寻准）** 是一款纯前端、零依赖、开箱即用的在线 FPS 鼠标灵敏度科学测试工具与 WebGL 3D 第一人称练习靶场，专为 **Valorant（无畏契约）、CS2、Apex Legends、Overwatch 2（守望先锋 2）、COD / 三角洲、Rainbow Six Siege** 等主流 FPS 玩家打造。

## ✨ 核心特性

- **极简 4 步引导式寻敏**：选游戏与鼠标 DPI → 自动匹配适中起点 → 3D 靶场实测感受 → 选择「太快减小 / 太慢增大 / 手感正好」，无复杂表单干扰。
- **WebGL 3D 第一人称实战靶场**：基于 Three.js 构建的立体射击场馆，严格按游戏 16:9 水平 FOV 与真实 `Yaw` 物理转角 1:1 映射鼠标位移；支持双假人连杀、横移跟枪、爆头/护甲分区判定、WASD 急停走位、右键开镜 (ADS) 与步枪/手枪持枪模型。
- **自适应二分收敛 + 多轮数据分析推荐区间**：综合历次实测的命中率、爆头率、TTK 反应速度与过冲/欠冲零点偏移，不仅输出最佳中心灵敏度，更给出**个人黄金灵敏度推荐区间**（远距架点下沿 / 机动跟枪上沿）。
- **全游戏无损换算**：基于物理 `cm/360°` 一键换算到 6 款主流 FPS 游戏。
- **全屏沉浸与纯键盘快捷键**：支持 `F` 一键全屏、`Space` 开测、结果页 `1 / 2 / 3` 或方向键极速选择。

## 🚀 在线体验

- 在线地址：https://yin-lang02.github.io/xunzhun/

## 🛠️ 本地运行

纯静态 HTML/CSS/JS 项目，无需安装 Node 依赖或构建工具：

```bash
# 克隆仓库后直接用任意静态服务器启动，或双击打开 index.html
python -m http.server 8765
# 浏览器访问 http://localhost:8765
```

## 📁 目录结构

```text
fps-sens-lab/
├── index.html       # 主页面与分步引导结构
├── styles.css       # 暗黑竞技风格与满窗/全屏样式
├── games.js         # 主流 FPS 引擎 Yaw 参数与 cm/360 换算公式
├── analytics.js     # 多轮实测加权回归与推荐灵敏度区间算法
├── aim-arena.js     # Three.js WebGL 3D 第一人称靶场引擎
├── app.js           # 自适应二分调敏与交互状态控制
├── three.min.js     # 本地化 Three.js r149 渲染引擎
├── robots.txt       # 搜索引擎爬虫规则
├── sitemap.xml      # 站点地图
└── deploy/          # 生产环境安全加固 Nginx / Caddy 配置模板
```

## 📄 License

MIT License
