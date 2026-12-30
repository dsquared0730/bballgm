import { PLAYER } from "../../common/constants.ts";
import {
	TWO_WAY_MAX_GAMES,
	TWO_WAY_MAX_GAMES_SHORT_ROSTER,
	TWO_WAY_FULL_STANDARD_ROSTER,
} from "../../common/twoWay.ts";
import { orderBy } from "../../common/utils.ts";
import { idb } from "../db/index.ts";
import { g } from "../util/index.ts";
import type { Player, UpdateEvents } from "../../common/types.ts";
import addFirstNameShort from "../util/addFirstNameShort.ts";
import {
	getPlayerYearsOfServiceBefore,
	getStandardPlayers,
	getTwoWayPlayers,
	isTwoWayActive,
} from "../core/twoWay/index.ts";
import { getTwoWaySalary, isEligibleForTwoWay } from "../../common/twoWay.ts";

const getGp = (p: Player) => {
	let gp = 0;
	for (const row of p.stats) {
		if (row.season === g.get("season") && !row.playoffs && row.tid === p.tid) {
			gp += row.gp ?? 0;
		}
	}
	return gp;
};

const attrs = [
	"pid",
	"firstName",
	"lastName",
	"age",
	"contract",
	"draft",
	"injury",
] as const;
const ratings = ["ovr", "pot", "skills", "pos"] as const;

const updateTwoWay = async (inputs: unknown, updateEvents: UpdateEvents) => {
	if (
		updateEvents.includes("firstRun") ||
		updateEvents.includes("playerMovement") ||
		updateEvents.includes("newPhase") ||
		updateEvents.includes("gameSim")
	) {
		const userTid = g.get("userTid");
		const active = isTwoWayActive();
		const twoWayRaw = active ? await getTwoWayPlayers(userTid) : [];
		const standard = active ? await getStandardPlayers(userTid) : [];

		const twoWay = addFirstNameShort(
			await idb.getCopies.playersPlus(twoWayRaw, {
				attrs,
				ratings,
				season: g.get("season"),
				showNoStats: true,
				showRookies: true,
				fuzz: true,
			}),
		).map((p) => ({
			...p,
			gp: getGp(twoWayRaw.find((p2) => p2.pid === p.pid)!),
		}));

		// Best free agents who could sign, not every one of them
		const freeAgentsRaw = active
			? orderBy(
					(
						await idb.cache.players.indexGetAll(
							"playersByTid",
							PLAYER.FREE_AGENT,
						)
					).filter((p) =>
						isEligibleForTwoWay({
							yearsOfServiceBefore: getPlayerYearsOfServiceBefore(p),
							contractLength: 1,
						}),
					),
					"value",
					"desc",
				).slice(0, 100)
			: [];
		const freeAgents = addFirstNameShort(
			await idb.getCopies.playersPlus(freeAgentsRaw, {
				attrs,
				ratings,
				season: g.get("season"),
				showNoStats: true,
				showRookies: true,
				fuzz: true,
			}),
		);

		return {
			active,
			freeAgents,
			maxGames: TWO_WAY_MAX_GAMES,
			maxGamesShortRoster: TWO_WAY_MAX_GAMES_SHORT_ROSTER,
			maxRosterSize: g.get("maxRosterSize"),
			maxTwoWay: g.get("maxTwoWayPlayers"),
			numStandard: standard.length,
			fullStandardRoster: TWO_WAY_FULL_STANDARD_ROSTER,
			twoWay,
			twoWaySalary: getTwoWaySalary(g.get("minContract")) / 1000,
		};
	}
};

export default updateTwoWay;
