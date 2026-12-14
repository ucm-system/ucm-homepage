#!/bin/bash

# UCM HomePage Docker 部署脚本

set -e

echo "======================================"
echo "UCM HomePage Docker 部署"
echo "======================================"
echo ""

# 构建镜像
echo "步骤 1: 构建 Docker 镜像..."
docker build -t ucm-homepage:latest .
echo "✓ 镜像构建完成"
echo ""

# 停止旧容器
echo "步骤 2: 停止旧容器..."
docker-compose down 2>/dev/null || true
echo "✓ 旧容器已停止"
echo ""

# 启动新容器
echo "步骤 3: 启动新容器..."
docker-compose up -d
echo "✓ 容器已启动"
echo ""

echo "======================================"
echo "部署完成！"
echo "======================================"
echo ""
echo "应用地址: http://localhost:3000"
echo ""
echo "数据将保存到: data/resources.json"
echo ""
echo "查看日志:"
echo "  docker-compose logs -f"
echo ""
echo "停止服务:"
echo "  docker-compose down"
echo ""
echo "修改配置后重启:"
echo "  ./restart.sh"
echo ""
