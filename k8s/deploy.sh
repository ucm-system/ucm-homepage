#!/bin/bash

# UCM HomePage K8s 部署脚本
# 仓库只提交示例清单 k8s/all-in-one.example.yaml；本脚本把它渲染成
# k8s/all-in-one.yaml（该文件不入库）后部署 Namespace + Deployment + Service + Ingress。

set -e

# 配置变量（可用参数覆盖）
NAMESPACE="ucm-homepage"
EXAMPLE_FILE="k8s/all-in-one.example.yaml"
YAML_FILE="k8s/all-in-one.yaml"
IMAGE_NAME="ghcr.io/ucm-system/ucm-homepage"
IMAGE_TAG="latest"
INGRESS_HOST="homepage.example.com"
DATA_PATH="/data/ucm-homepage"
ACTION="deploy"
BUILD=false

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

usage() {
  cat <<EOF
用法: $0 [选项]

  -d, --delete          删除部署
  -i, --image IMAGE     镜像名（默认 ${IMAGE_NAME}）
  -t, --tag TAG         镜像标签（默认 ${IMAGE_TAG}）
      --host HOST       Ingress 域名（默认 ${INGRESS_HOST}）
      --data PATH       数据目录 hostPath（默认 ${DATA_PATH}）
      --build           部署前本地构建并推送镜像
  -h, --help            显示本帮助

注意：若 ${YAML_FILE} 已存在，将直接使用它，镜像/域名/路径参数会被忽略。
EOF
}

echo -e "${GREEN}======================================${NC}"
echo -e "${GREEN}UCM Homepage K8s 部署脚本${NC}"
echo -e "${GREEN}======================================${NC}"
echo ""

# 检查 kubectl
if ! command -v kubectl &> /dev/null; then
    echo -e "${RED}错误: kubectl 未安装${NC}"
    exit 1
fi

# 检查集群连接
echo -e "${YELLOW}检查 Kubernetes 集群连接...${NC}"
if ! kubectl cluster-info &> /dev/null; then
    echo -e "${RED}错误: 无法连接到 Kubernetes 集群${NC}"
    exit 1
fi
echo -e "${GREEN}集群连接正常${NC}"
echo ""

# 解析参数
while [[ $# -gt 0 ]]; do
  case $1 in
    --delete|-d)
      ACTION="delete"
      shift
      ;;
    --image|-i)
      IMAGE_NAME="$2"
      shift 2
      ;;
    --tag|-t)
      IMAGE_TAG="$2"
      shift 2
      ;;
    --host)
      INGRESS_HOST="$2"
      shift 2
      ;;
    --data)
      DATA_PATH="$2"
      shift 2
      ;;
    --build)
      BUILD=true
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      usage
      exit 1
      ;;
  esac
done

if [ "$ACTION" = "delete" ]; then
    echo -e "${YELLOW}删除部署...${NC}"
    if [ -f "$YAML_FILE" ]; then
      kubectl delete -f "$YAML_FILE" --ignore-not-found
    else
      kubectl delete namespace "$NAMESPACE" --ignore-not-found
    fi
    echo -e "${GREEN}部署已删除${NC}"
    exit 0
fi

FULL_IMAGE="${IMAGE_NAME}:${IMAGE_TAG}"

# 准备清单
if [ -f "$YAML_FILE" ]; then
    echo -e "${YELLOW}使用已存在的 ${YAML_FILE}（--image/--tag/--host/--data 参数被忽略）${NC}"
else
    echo -e "${YELLOW}从示例渲染 ${YAML_FILE}${NC}"
    sed \
      -e "s#__IMAGE__#${FULL_IMAGE}#" \
      -e "s#__INGRESS_HOST__#${INGRESS_HOST}#" \
      -e "s#__DATA_PATH__#${DATA_PATH}#" \
      "$EXAMPLE_FILE" > "$YAML_FILE"
fi
echo -e "${GREEN}镜像: ${FULL_IMAGE}${NC}"
echo ""

# 可选：本地构建并推送镜像
if [ "$BUILD" = true ]; then
    echo -e "${YELLOW}构建 Docker 镜像...${NC}"
    docker build -t "${FULL_IMAGE}" .
    echo -e "${YELLOW}推送镜像到仓库...${NC}"
    docker push "${FULL_IMAGE}"
    echo ""
fi

# 部署到 Kubernetes
echo -e "${YELLOW}部署到 Kubernetes...${NC}"
kubectl apply -f "$YAML_FILE"
echo -e "${GREEN}部署完成${NC}"
echo ""

# 等待 Pod 就绪
echo -e "${YELLOW}等待 Pod 就绪...${NC}"
kubectl wait --for=condition=ready pod -l app=ucm-homepage -n "${NAMESPACE}" --timeout=120s || true
echo ""

# 显示状态
echo -e "${GREEN}======================================${NC}"
echo -e "${GREEN}部署完成！${NC}"
echo -e "${GREEN}======================================${NC}"
echo ""
echo -e "${YELLOW}Pod 状态:${NC}"
kubectl get pods -l app=ucm-homepage -n "${NAMESPACE}"
echo ""
echo -e "${YELLOW}访问地址: http://${INGRESS_HOST}${NC}"
echo ""
echo -e "${YELLOW}常用命令:${NC}"
echo "  查看日志:     kubectl logs -l app=ucm-homepage -n ${NAMESPACE} -f"
echo "  查看 Pod:     kubectl get pods -n ${NAMESPACE}"
echo "  重启部署:     kubectl rollout restart deployment ucm-homepage -n ${NAMESPACE}"
echo "  删除部署:     kubectl delete -f ${YAML_FILE}"
echo "  编辑资源数据:  vi ${DATA_PATH}/resources.json"
echo ""
