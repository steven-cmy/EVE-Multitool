import { esiAuthedSend, isEsiRequestError } from './authed';
import type { operations } from './schema';
import { SCOPE_MAIL_SEND, SCOPE_OPEN_WINDOW } from './scopes';

/**
 * 游戏内邮件，两条路：
 *
 * - `POST /characters/{id}/mail`：直接发出，不能撤回。限流组 `char-social`，15 分钟 600 个令牌。
 * - `POST /ui/openwindow/newmail`：在游戏里打开写好的邮件，由玩家自己发送，成功返回 204。
 *   限流组 `ui`，15 分钟 900 个令牌。
 */

type NewMail =
  operations['PostCharactersCharacterIdMail']['requestBody']['content']['application/json'];
type MailWindow =
  operations['PostUiOpenwindowNewmail']['requestBody']['content']['application/json'];

/** 规范里两个接口的限制（兼容日期 2026-11-19；生成的类型里没有长度） */
export const MAIL_LIMITS = { subject: 1000, body: 10000, recipients: 50 } as const;

export interface MailRecipient {
  kind: 'character' | 'corporation' | 'alliance';
  id: number;
}

export interface Mail {
  recipients: MailRecipient[];
  subject: string;
  body: string;
}

const isGroup = ({ kind }: MailRecipient) => kind !== 'character';
/** 军团和联盟都是邮件组，一封邮件只能发给一个（规范原文：only send to one mailing group, at a time） */
export const mailGroups = (recipients: MailRecipient[]) => recipients.filter(isGroup);

/** 直接发出，返回邮件编号。`approved_cost` 固定为 0：不替用户付联络费 */
export const sendMail = (characterId: number, { recipients, subject, body }: Mail) =>
  esiAuthedSend<number>(
    'POST',
    `/characters/${characterId}/mail/`,
    { characterId, scope: SCOPE_MAIL_SEND },
    {
      approved_cost: 0,
      recipients: recipients.map(({ kind, id }) => ({ recipient_type: kind, recipient_id: id })),
      subject,
      body,
    } satisfies NewMail,
  );

/** 打开窗口时 `recipients` 至少要一个，只发给军团或联盟时填自己 */
export const needsSelf = (recipients: MailRecipient[]) => recipients.every(isGroup);

export function openMailWindow(characterId: number, { recipients, subject, body }: Mail) {
  const people = recipients.filter((entry) => !isGroup(entry)).map(({ id }) => id);
  const group = mailGroups(recipients)[0]?.id;
  return esiAuthedSend<void>(
    'POST',
    '/ui/openwindow/newmail/',
    { characterId, scope: SCOPE_OPEN_WINDOW },
    {
      recipients: people.length ? people : [characterId],
      subject,
      body,
      ...(group ? { to_corp_or_alliance_id: group } : {}),
    } satisfies MailWindow,
  );
}

/**
 * 游戏服务器拒绝时 ESI 返回 520，原因里带这些名字（社区所见，规范没有写）：
 * 对方要收联络费、发得太快。这时邮件肯定没有发出，和别的 5xx 不同
 */
const REFUSED = /ContactCostNotApproved|MailStopSpamming/i;
export const isMailRefused = (error: unknown): boolean =>
  isEsiRequestError(error) && error.status === 520 && REFUSED.test(error.reason ?? '');
