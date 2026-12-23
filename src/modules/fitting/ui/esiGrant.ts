/** 追加授权的登录链接（已有的权限一并带上）；授权后回到装配工具 */
export const grantRoute = (character: { id: number; scopes: string[] }, scopes: string[] = []) => ({
  name: 'sso-login',
  query: {
    character: character.id,
    scope: [...new Set([...character.scopes, ...scopes])].join(' '),
    redirect: '/fitting',
  },
});
