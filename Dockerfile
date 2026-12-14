# UCM Homepage - Unified Image (Frontend + Backend)
# 使用 node:22-alpine 基础镜像（自带 wget）
FROM node:22-alpine

WORKDIR /app

# Copy package files and install dependencies
COPY package*.json ./
RUN npm ci --production

# Copy application code
COPY server.js ./
COPY src/ ./src/

# 脱敏示例数据：没有挂载数据卷时，服务用它初始化（真实数据与图标不进镜像）
COPY data/resources.example.json ./data/resources.example.json

# Create data directory structure (运行时挂载)
RUN mkdir -p /app/data/icons/services /app/data/icons/custom

EXPOSE 3000

# 使用 wget 进行健康检查（Alpine 默认自带 wget）
HEALTHCHECK --interval=30s --timeout=10s --retries=3 --start-period=10s \
  CMD wget -q --spider http://localhost:3000/health || exit 1

CMD ["node", "server.js"]
