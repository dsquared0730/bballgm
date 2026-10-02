import type { ForfeitedDraftPick } from "../../../common/types.ts";

const isForfeitedDraftPick = (
	forfeitedDraftPicks: ForfeitedDraftPick[],
	dp: {
		originalTid: number;
		round: number;
		season: number;
	},
) => {
	return forfeitedDraftPicks.some(
		(forfeited) =>
			forfeited.originalTid === dp.originalTid &&
			forfeited.round === dp.round &&
			forfeited.season === dp.season,
	);
};

export default isForfeitedDraftPick;
