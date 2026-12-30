import getCapHold from "./getCapHold.ts";
import getPayroll from "./getPayroll.ts";

// Payroll plus cap holds, for deciding if a team has cap space. Use getPayroll for luxury tax, aprons, and trades.
const getPayrollWithHolds = async (tid: number) => {
	return (await getPayroll(tid)) + (await getCapHold(tid));
};

export default getPayrollWithHolds;
