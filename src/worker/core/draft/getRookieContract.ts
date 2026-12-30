import { PHASE } from "../../../common/constants.ts";
import type { Phase } from "../../../common/types.ts";
import { g } from "../../util/index.ts";
import getRookieContractLength from "./getRookieContractLength.ts";
import getRookieSalaries from "./getRookieSalaries.ts";

// Rookie scale contract for a player at his draft position. Pick is the pick within the round, like in draft.pick.
const getRookieContract = (
	draft: { round: number; pick: number },
	phase: Phase = g.get("phase"),
) => {
	const rookieSalaries = getRookieSalaries();
	const i = draft.pick - 1 + g.get("numActiveTeams") * (draft.round - 1);
	const amount = rookieSalaries[i] ?? g.get("minContract");

	// Season is not incremented until the preseason, so a contract signed in the offseason starts next season
	let exp = g.get("season") + getRookieContractLength(draft.round);
	if (phase <= PHASE.PLAYOFFS) {
		exp -= 1;
	}

	return {
		amount,
		exp,
		rookie: true as const,
	};
};

export default getRookieContract;
