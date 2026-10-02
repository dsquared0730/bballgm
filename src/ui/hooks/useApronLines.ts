import { getPayrollLines } from "../../common/nbaRules.ts";
import { useLocal } from "../util/local.ts";

// First and second apron, in thousands of dollars. Undefined if NBA-style rules are not in effect.
const useApronLines = () => {
	const {
		firstApronOverride,
		luxuryPayroll,
		luxuryPayrollOverride,
		nbaStyleRules,
		salaryCap,
		salaryCapType,
		secondApronOverride,
	} = useLocal([
		"firstApronOverride",
		"luxuryPayroll",
		"luxuryPayrollOverride",
		"nbaStyleRules",
		"salaryCap",
		"salaryCapType",
		"secondApronOverride",
	]);

	const { firstApron, secondApron } = getPayrollLines({
		firstApronOverride,
		luxuryPayroll,
		luxuryPayrollOverride,
		nbaStyleRules,
		salaryCap,
		salaryCapType,
		secondApronOverride,
	});

	return { firstApron, secondApron };
};

export default useApronLines;
