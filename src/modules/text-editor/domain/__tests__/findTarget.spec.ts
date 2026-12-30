import { describe, expect, it, vi } from 'vitest';
import { stationLink } from '../findTarget';

const STATIONS: Record<number, { typeID: number }> = {
  60003760: { typeID: 52678 },
  60008494: { typeID: 1932 },
};

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getSdeRecord: async (_: string, id: number) => STATIONS[id],
}));

describe('stationLink', () => {
  it('uses the station type from the SDE', async () => {
    expect((await stationLink(60008494, 'Amarr'))?.href).toBe('showinfo:1932//60008494');
  });

  it('writes Jita 4-4 the way the game does', async () => {
    expect((await stationLink(60003760, 'Jita'))?.href).toBe('showinfo:1529//60003760');
  });

  it('has no link for an unknown station', async () => {
    expect(await stationLink(1, 'x')).toBeUndefined();
  });
});
