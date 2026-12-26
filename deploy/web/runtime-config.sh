#!/bin/sh
# web 镜像的运行时配置：容器启动时（nginx 官方入口会依次执行 /docker-entrypoint.d/*.sh）按环境变量生成 /config.js，
# 前端优先读它，没设的项退回构建时的 VITE_* 默认值。一个变量都没设时什么都不改，行为与没有这个脚本完全一致。
#
#   EVE_SSO_CLIENT_ID              EVE SSO 的 client_id（公开值；回调地址始终按当前域名生成：https://<域名>/sso/callback）
#   EVE_STATUS_URL                 页脚的状态页链接
#   EVE_BACKEND_BASE               后端地址（不带结尾斜杠）
#   EVE_ICON_SERVICE_BASE          图标服务地址（主）
#   EVE_ICON_SERVICE_FALLBACK_BASE 图标服务地址（备用）
#   EVE_MODEL_PREVIEW              填 none 关掉 3D 预览（物品页的“预览”和装配圆环的 3D 按钮）；其他值忽略
#   APP_BASE_DOMAIN                基础域名（如 example.com），按约定拼出上面的服务地址（全部 https）：
#                                    后端            https://api.<域名>
#                                    图标服务（主）  https://api.<域名>/v1/icons   （后端自带的图标接口，与构建时默认一致）
#                                    图标服务（备用）https://icons.<域名>          （独立图标主机名，与构建时默认一致）
#                                    状态页          https://status.<域名>/status/eve-multitool
#                                  优先级：上面单独的变量 > APP_BASE_DOMAIN 拼出的值 > 构建时的 VITE_* 默认值。
#                                  只用来拼这些服务地址，SSO 回调始终按当前页面域名生成，不受它影响。
#
# 地址类的变量填 none 表示关闭（不退回构建时的默认地址）。
# 安全：值只接受白名单字符（client_id 是字母数字加 _ -，地址是 http(s) 加 URL 里常见的字符），
# 不合法的值直接忽略并在日志里提示变量名，所以不可能把引号、反斜杠、换行或脚本带进 config.js。
# 后端和图标服务的域名还会加进 CSP（页面的 meta 和 nginx 响应头）的 connect-src / img-src，否则浏览器会拦截。
#
# 后端地址同时写进 nginx 的 og-backend.inc，战报分享链接的预览图（og:image）指向它。
#
# EVE_WEB_ROOT / EVE_CSP_INC / EVE_OG_INC / EVE_WEB_BACKUP 只给测试用，改它们指向临时目录。
set -eu

ROOT="${EVE_WEB_ROOT:-/usr/share/nginx/html}"
CSP_INC="${EVE_CSP_INC:-/etc/nginx/conf.d/security-headers.inc}"
OG_INC="${EVE_OG_INC:-/etc/nginx/conf.d/og-backend.inc}"
BACKUP="${EVE_WEB_BACKUP:-/tmp/runtime-config}"

log() { echo "runtime-config: $*" >&2; }

trim() { printf '%s' "$1" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'; }

valid_id() {
  case "$1" in '' | *[!A-Za-z0-9_-]*) return 1 ;; esac
  [ "${#1}" -le 128 ]
}

valid_url() {
  case "$1" in http://?* | https://?*) ;; *) return 1 ;; esac
  case "$1" in *[!A-Za-z0-9._~:/?#@%\&=+,\;-]*) return 1 ;; esac
  return 0
}

json=""
add() { json="${json:+$json,}\"$1\":\"$2\""; }

IMG=""
CONN=""
BACKEND_ORIGIN=""
# 把地址的 origin 加进 CSP 要放的列表（已有的不重复）；origin 不规整时只提示，不影响配置本身
csp_origin() { # <变量名> <地址> <img|both>
  origin=$(printf '%s' "$2" | sed -E 's|^(https?://[^/?#]+).*|\1|')
  if ! printf '%s' "$origin" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'; then
    log "$1: cannot derive a CSP origin, not added to the content security policy"
    return 0
  fi
  case " $IMG " in *" $origin "*) ;; *) IMG="${IMG:+$IMG }$origin" ;; esac
  if [ "$3" = both ]; then
    # https 来源不包含 wss（团队房间的 WebSocket），两种都要列
    case " $CONN " in *" $origin "*) ;; *) CONN="${CONN:+$CONN }$origin ws${origin#http}" ;; esac
  fi
}

item_id() { # <json 键> <变量名> <值>
  v=$(trim "$3")
  [ -n "$v" ] || return 0
  if valid_id "$v"; then add "$1" "$v"; else log "ignoring $2: not a valid client id"; fi
}

item_url() { # <json 键> <变量名> <值> <csp: none|img|both>
  v=$(trim "$3")
  [ -n "$v" ] || return 0
  lower=$(printf '%s' "$v" | tr 'A-Z' 'a-z')
  if [ "$lower" = none ]; then
    add "$1" none
  elif valid_url "$v"; then
    add "$1" "$v"
    [ "$4" = none ] || csp_origin "$2" "$v" "$4"
    [ "$1" != backendBase ] || BACKEND_ORIGIN=$(printf '%s' "$v" | sed -E 's|^(https?://[^/?#]+).*|\1|')
  else
    log "ignoring $2: not a valid http(s) address"
  fi
}

# 基础域名：只接受合法的域名（至少两段，每段字母数字加连字符），不合法就忽略并只提示变量名
D=""
base=$(trim "${APP_BASE_DOMAIN:-}")
if [ -n "$base" ]; then
  base=$(printf '%s' "$base" | tr 'A-Z' 'a-z')
  case "$base" in *[!a-z0-9.-]*) base="" ;; esac # 先挡掉换行等字符：grep 是逐行匹配的
  if [ -n "$base" ] && printf '%s' "$base" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' && [ "${#base}" -le 253 ]; then
    D="$base"
  else
    log "ignoring APP_BASE_DOMAIN: not a valid domain name"
  fi
fi

# 单独的变量没设（空）时才用拼出的值；设了（包括 none）就以单独的为准
derived() { # <变量值> <拼出的值>
  if [ -n "$(trim "$1")" ]; then printf '%s' "$1"; elif [ -n "$D" ]; then printf '%s' "$2"; fi
}

item_id ssoClientId EVE_SSO_CLIENT_ID "${EVE_SSO_CLIENT_ID:-}"
item_url statusUrl EVE_STATUS_URL "$(derived "${EVE_STATUS_URL:-}" "https://status.$D/status/eve-multitool")" none
item_url backendBase EVE_BACKEND_BASE "$(derived "${EVE_BACKEND_BASE:-}" "https://api.$D")" both
item_url iconServiceBase EVE_ICON_SERVICE_BASE "$(derived "${EVE_ICON_SERVICE_BASE:-}" "https://api.$D/v1/icons")" img
item_url iconServiceFallbackBase EVE_ICON_SERVICE_FALLBACK_BASE "$(derived "${EVE_ICON_SERVICE_FALLBACK_BASE:-}" "https://icons.$D")" img

# 只有“关掉”这一种写法：能不能用本来就看后端有没有启用 models 模块
case "$(trim "${EVE_MODEL_PREVIEW:-}" | tr 'A-Z' 'a-z')" in
  '') ;;
  none) add modelPreview none ;;
  *) log "ignoring EVE_MODEL_PREVIEW: only none is supported" ;;
esac

# 战报链接预览要的后端地址（只写 origin，且必须是规整的 http(s) 主机名）；写给 nginx 的 og-backend.inc
if printf '%s' "$BACKEND_ORIGIN" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?$' && [ -f "$OG_INC" ]; then
  printf 'set $og_backend "%s";\n' "$BACKEND_ORIGIN" >"$OG_INC"
  log "wrote $OG_INC"
fi

# 没有任何有效配置：不动任何文件
if [ -z "$json" ]; then
  exit 0
fi

tmp="$ROOT/.config.js.tmp"
printf 'window.__EVE_CONFIG__ = {%s};\n' "$json" >"$tmp"
mv "$tmp" "$ROOT/config.js"
log "wrote $ROOT/config.js"

# 把新的 origin 加进 CSP。每次都从第一次备份下来的原件出发，重启容器不会重复追加
extend_csp() { # <文件>
  file="$1"
  [ -f "$file" ] || return 0
  mkdir -p "$BACKUP"
  saved="$BACKUP/$(basename "$file")"
  if [ -f "$saved" ]; then cp "$saved" "$file"; else cp "$file" "$saved"; fi
  if [ -n "$IMG" ]; then sed -i -E "s|; font-src| $IMG; font-src|" "$file"; fi
  if [ -n "$CONN" ]; then sed -i -E "s|; object-src| $CONN; object-src|" "$file"; fi
}

if [ -n "$IMG$CONN" ]; then
  extend_csp "$ROOT/index.html"
  extend_csp "$CSP_INC"
fi
