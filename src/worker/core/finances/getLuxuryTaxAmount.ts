import { g } from "../../util/index.ts";
import getPayrollLines from "./getPayrollLines.ts";

const getLuxuryTaxAmount = (payroll: number) => {
	const { luxuryPayroll } = getPayrollLines();

	// Only apply luxury tax if hard cap is disabled!
	if (payroll > luxuryPayroll && g.get("salaryCapType") !== "hard") {
		return g.get("luxuryTax") * (payroll - luxuryPayroll);
	}

	return 0;
};

export default getLuxuryTaxAmount;
