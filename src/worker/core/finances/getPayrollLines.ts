import { getPayrollLines as getPayrollLinesFromSettings } from "../../../common/nbaRules.ts";
import { g } from "../../util/index.ts";

// Luxury tax line and aprons currently in effect, in thousands of dollars
const getPayrollLines = () => {
	return getPayrollLinesFromSettings({
		firstApronOverride: g.get("firstApronOverride"),
		luxuryPayroll: g.get("luxuryPayroll"),
		luxuryPayrollOverride: g.get("luxuryPayrollOverride"),
		nbaStyleRules: g.get("nbaStyleRules"),
		salaryCap: g.get("salaryCap"),
		salaryCapType: g.get("salaryCapType"),
		secondApronOverride: g.get("secondApronOverride"),
	});
};

export default getPayrollLines;
