import { PHASE } from "../../../common/constants.ts";
import { isTwoWayAvailable, twoWayActive } from "../../../common/twoWay.ts";
import type { Player } from "../../../common/types.ts";
import { g } from "../../util/index.ts";

const getRegularSeasonGp = (p: Pick<Player, "stats" | "tid">) => {
	const season = g.get("season");
	let gp = 0;
	for (const row of p.stats) {
		if (row.season === season && !row.playoffs && row.tid === p.tid) {
			gp += row.gp ?? 0;
		}
	}
	return gp;
};

// Two-way players can only be active for a limited number of games, and not in the playoffs. Those who can't play are left out of the game entirely, like an inactive player.
const filterTwoWayAvailability = <T extends Player>(players: T[]) => {
	if (
		!twoWayActive({
			maxTwoWayPlayers: g.get("maxTwoWayPlayers"),
			nbaStyleRules: g.get("nbaStyleRules"),
			salaryCapType: g.get("salaryCapType"),
		})
	) {
		return players;
	}

	const twoWayPlayers = players.filter((p) => p.contract.twoWay);
	if (twoWayPlayers.length === 0) {
		return players;
	}

	const playoffs = g.get("phase") === PHASE.PLAYOFFS;
	const numStandard = players.length - twoWayPlayers.length;
	const teamTwoWayGp = twoWayPlayers.reduce(
		(sum, p) => sum + getRegularSeasonGp(p),
		0,
	);

	return players.filter(
		(p) =>
			!p.contract.twoWay ||
			isTwoWayAvailable({
				gp: getRegularSeasonGp(p),
				teamTwoWayGp,
				numStandard,
				playoffs,
			}),
	);
};

export default filterTwoWayAvailability;
