import { isAuthError } from '@/core/esi/authed';
import type { EsiErrorKind } from '@/core/esi/authed';
import { useAuth } from '@/core/sso/authPrompt';

/** 传给 AuthHint 的属性（除了说明文字） */
export interface CharacterAuthNeed {
  characterId: number;
  scopes: string[];
  refused: boolean;
}

/** 多个角色一起读数据时，找出哪几个要授权 */
export function useCharacterAuth() {
  const { need } = useAuth();
  const needsOf = (ids: readonly number[], scope: string, errorOf: (id: number) => EsiErrorKind | undefined): CharacterAuthNeed[] =>
    ids.flatMap((characterId) => {
      const error = errorOf(characterId);
      const refused = isAuthError(error);
      return refused || need([scope], characterId) ? [{ characterId, scopes: [scope], refused }] : [];
    });
  return { needsOf };
}
