import { toUI } from "../../util/index.ts";
import type {
	GameAttributesLeagueWithHistory,
	GameAttributesLeague,
	LocalStateUI,
} from "../../../common/types.ts";
import { unwrapGameAttribute } from "../../../common/unwrapGameAttribute.ts";
import { gameAttributesSyncedToUi } from "../../../common/gameAttributesSyncedToUi.ts";
import { getPayrollLines } from "../../../common/nbaRules.ts";

const payrollLineKeys = [
	"firstApronOverride",
	"luxuryPayroll",
	"luxuryPayrollOverride",
	"nbaStyleRules",
	"salaryCap",
	"salaryCapType",
	"secondApronOverride",
] as const;

const gameAttributesToUI = async (
	gameAttributes: GameAttributesLeagueWithHistory,
) => {
	const update: Partial<GameAttributesLeague> = {};
	let updated = false;
	for (const key of gameAttributesSyncedToUi) {
		if (Object.hasOwn(gameAttributes, key)) {
			(update as any)[key] = unwrapGameAttribute(gameAttributes, key);
			updated = true;
		}
	}

	// The UI only cares about the luxury tax line that is actually in effect, which is derived from the salary cap when NBA-style rules are on
	if (
		Object.hasOwn(update, "luxuryPayroll") &&
		payrollLineKeys.every((key) => Object.hasOwn(gameAttributes, key))
	) {
		update.luxuryPayroll = getPayrollLines({
			firstApronOverride: unwrapGameAttribute(
				gameAttributes,
				"firstApronOverride",
			),
			luxuryPayroll: unwrapGameAttribute(gameAttributes, "luxuryPayroll"),
			luxuryPayrollOverride: unwrapGameAttribute(
				gameAttributes,
				"luxuryPayrollOverride",
			),
			nbaStyleRules: unwrapGameAttribute(gameAttributes, "nbaStyleRules"),
			salaryCap: unwrapGameAttribute(gameAttributes, "salaryCap"),
			salaryCapType: unwrapGameAttribute(gameAttributes, "salaryCapType"),
			secondApronOverride: unwrapGameAttribute(
				gameAttributes,
				"secondApronOverride",
			),
		}).luxuryPayroll;
	}

	let flagOverrides: LocalStateUI["flagOverrides"] | undefined;
	if (gameAttributes.playerBioInfo) {
		flagOverrides = {};
		const countries = gameAttributes.playerBioInfo.countries;
		if (countries) {
			for (const [country, { flag }] of Object.entries(countries)) {
				if (flag !== undefined) {
					flagOverrides[country] = flag;
				}
			}
		}
	}

	if (updated) {
		await toUI("setGameAttributes", [update, flagOverrides]);
	}
};

export default gameAttributesToUI;
