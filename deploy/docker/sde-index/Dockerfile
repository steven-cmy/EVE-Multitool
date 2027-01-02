# 构建上下文是仓库根目录：docker build -f deploy/docker/sde-index/Dockerfile .
# 最后的镜像只放生成脚本和入口，不装任何依赖（脚本只用 Node 内置模块，地图模型的解码器已经打进一个文件）。

# ---- 构建阶段：地图模型的打包脚本连同解码器打成一个文件 ----
FROM node:26.15.1-alpine3.25 AS pack
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY scripts ./scripts
COPY deploy/docker/sde-index/lib.mjs ./deploy/docker/sde-index/
# --check 只载入解码器，打坏了在这里就停下
RUN npx rolldown scripts/map-models/pack.mjs --platform node --format esm --minify --no-code-splitting --file /out/pack-models.mjs \
    && node /out/pack-models.mjs --check

# ---- 运行阶段 ----
FROM node:26.15.1-alpine3.25
LABEL org.opencontainers.image.licenses="GPL-3.0-only" \
      org.opencontainers.image.source="https://github.com/steven-cmy/EVE-Multitool"
WORKDIR /app
COPY LICENSE NOTICE ./
COPY scripts/build-sde-index.mjs scripts/typeFlags.mjs scripts/jsonl.mjs scripts/systemPlanets.mjs scripts/systemServices.mjs scripts/mapCharacter.mjs scripts/agents.mjs scripts/sdeLists.mjs scripts/sdeRigs.mjs scripts/wormholes.mjs scripts/wormholeSkies.mjs scripts/starbases.mjs scripts/landmarks.mjs scripts/npcNames.mjs scripts/typeVariations.mjs scripts/modelLists.mjs scripts/clientMap.mjs scripts/clientTexts.mjs scripts/fsdBinary.mjs scripts/dungeons.mjs scripts/missionRewards.mjs scripts/dungeonNpcs.mjs scripts/dungeonDrops.mjs ./scripts/
# 副本里有哪些怪：生成脚本按这份清单取数值。内容整理自 EVE University Wiki，授权见旁边的 LICENSE.md
COPY src/modules/dungeon/data/spawns.json src/modules/dungeon/data/LICENSE.md ./src/modules/dungeon/data/
COPY scripts/model-preview/models.mjs scripts/model-preview/missiles.mjs scripts/model-preview/skins.mjs scripts/model-preview/skies.mjs scripts/model-preview/packed.mjs scripts/model-preview/wrecks.mjs scripts/model-preview/resources.mjs ./scripts/model-preview/
COPY deploy/docker/sde-index/entrypoint.mjs deploy/docker/sde-index/lib.mjs ./
COPY --from=pack /out/pack-models.mjs ./
ENV SDE_DATA_DIR=/data
# 数据卷由 compose 挂载，运行用户由 compose 的 user 指定
HEALTHCHECK --interval=5m --timeout=10s --start-period=15m --retries=1 \
    CMD ["node", "/app/entrypoint.mjs", "--healthcheck"]
CMD ["node", "/app/entrypoint.mjs"]
