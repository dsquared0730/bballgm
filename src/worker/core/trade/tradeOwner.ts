import { PLAYER } from "../../../common/constants.ts";
import type { Player, PlayerWithoutKey } from "../../../common/types.ts";
import { idb } from "../../db/index.ts";

// The team a player belongs to for trades. For a player whose rights are held, that's the team holding them.
export const getTradeOwner = (p: Pick<PlayerWithoutKey, "tid" | "rights">) => {
	return p.tid === PLAYER.DRAFT_RIGHTS && p.rights ? p.rights.tid : p.tid;
};

export const setTradeOwner = (
	p: Pick<PlayerWithoutKey, "tid" | "rights">,
	tid: number,
) => {
	if (p.tid === PLAYER.DRAFT_RIGHTS && p.rights) {
		p.rights = { ...p.rights, tid };
	} else {
		p.tid = tid;
	}
};

export const isRightsOnly = (p: Pick<PlayerWithoutKey, "tid">) => {
	return p.tid === PLAYER.DRAFT_RIGHTS;
};

// Everyone a team can trade: its roster and the draft rights it holds
export const getTradePlayers = async (tid: number): Promise<Player[]> => {
	const roster = await idb.cache.players.indexGetAll("playersByTid", tid);
	const rights = (
		await idb.cache.players.indexGetAll("playersByTid", PLAYER.DRAFT_RIGHTS)
	).filter((p) => p.rights?.tid === tid);
	return [...roster, ...rights];
};
