import { idb } from "../../db/index.ts";
import { PHASE, PLAYER } from "../../../common/constants.ts";
import {
	countsAsCapHold,
	draftRightsActive,
} from "../../../common/draftRights.ts";
import { g } from "../../util/index.ts";

/**
 * Cap space taken up by unsigned first round picks whose rights a team holds, like the NBA. This is only for checking whether there is room to sign someone, it is not part of payroll for luxury tax or trades.
 *
 * @return Amount in thousands of dollars
 */
const getCapHold = async (tid: number) => {
	if (
		!draftRightsActive({
			nbaStyleRules: g.get("nbaStyleRules"),
			salaryCapType: g.get("salaryCapType"),
		})
	) {
		return 0;
	}

	const players = await idb.cache.players.indexGetAll(
		"playersByTid",
		PLAYER.DRAFT_RIGHTS,
	);

	let hold = 0;
	for (const p of players) {
		if (
			p.rights?.tid === tid &&
			countsAsCapHold(p, g.get("season"), g.get("phase") > PHASE.PLAYOFFS)
		) {
			hold += p.contract.amount;
		}
	}
	return hold;
};

export default getCapHold;
