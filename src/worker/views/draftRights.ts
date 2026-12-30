import { PHASE } from "../../common/constants.ts";
import {
	countsAsCapHold,
	getRightsLapseSeason,
	isStillUnderIntlContract,
} from "../../common/draftRights.ts";
import { draft, team } from "../core/index.ts";
import { idb } from "../db/index.ts";
import { g } from "../util/index.ts";
import type { UpdateEvents } from "../../common/types.ts";
import addFirstNameShort from "../util/addFirstNameShort.ts";
import { groupByUnique } from "../../common/utils.ts";

const updateDraftRights = async (
	inputs: unknown,
	updateEvents: UpdateEvents,
) => {
	if (
		updateEvents.includes("firstRun") ||
		updateEvents.includes("playerMovement") ||
		updateEvents.includes("newPhase") ||
		updateEvents.includes("gameAttributes")
	) {
		const userTid = g.get("userTid");
		const playersRaw = await draft.draftRights.getDraftRightsPlayers(userTid);
		const rawByPid = groupByUnique(playersRaw, "pid");

		const season = g.get("season");
		const afterPlayoffs = g.get("phase") > PHASE.PLAYOFFS;

		const playersPlus = addFirstNameShort(
			await idb.getCopies.playersPlus(playersRaw, {
				attrs: [
					"pid",
					"firstName",
					"lastName",
					"age",
					"contract",
					"draft",
					"injury",
				],
				ratings: ["ovr", "pot", "skills", "pos"],
				season,
				fuzz: true,
				showNoStats: true,
				showRookies: true,
			}),
		);

		const players = playersPlus.map((p) => {
			const raw = rawByPid[p.pid]!;
			const underContract = isStillUnderIntlContract(
				raw,
				season,
				afterPlayoffs,
			);
			return {
				...p,
				intlThrough: raw.intlContract?.through,
				underContract,
				capHold: countsAsCapHold(raw, season, afterPlayoffs)
					? raw.contract.amount / 1000
					: 0,
				lapseSeason: getRightsLapseSeason(raw),
			};
		});

		return {
			players,
			capHold: (await team.getCapHold(userTid)) / 1000,
			rightsActive: draft.draftRights.isDraftRightsActive(),
			phase: g.get("phase"),
		};
	}
};

export default updateDraftRights;
