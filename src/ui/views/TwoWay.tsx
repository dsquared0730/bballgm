import { useState } from "react";
import type { View } from "../../common/types.ts";
import { DataTable } from "../components/DataTable/index.tsx";
import { wrappedPlayerNameLabels } from "../components/PlayerNameLabels.tsx";
import useTitleBar from "../hooks/useTitleBar.tsx";
import { helpers } from "../util/helpers.ts";
import { showNotification } from "../util/showNotification.ts";
import { toWorker } from "../util/toWorker.ts";

const baseCols = [
	{ title: "Name" },
	{ title: "Pos" },
	{ title: "Age" },
	{ title: "Ovr", desc: "Overall rating" },
	{ title: "Pot", desc: "Potential" },
];

const TwoWay = ({
	active,
	freeAgents,
	fullStandardRoster,
	maxGames,
	maxGamesShortRoster,
	maxRosterSize,
	maxTwoWay,
	numStandard,
	twoWay,
	twoWaySalary,
}: View<"twoWay">) => {
	useTitleBar({ title: "Two-Way Contracts" });

	const [processing, setProcessing] = useState(false);

	const run = async (action: () => Promise<unknown>) => {
		setProcessing(true);
		try {
			await action();
		} catch (error) {
			showNotification({
				type: "error",
				text: error instanceof Error ? error.message : "Something went wrong",
			});
		}
		setProcessing(false);
	};

	if (!active) {
		return (
			<p className="alert alert-warning">
				Two-way contracts only apply with NBA-Style Trade Rules, a soft cap, and
				a "# Two-Way Contracts" setting above 0.
			</p>
		);
	}

	const nameCell = (p: (typeof twoWay)[number] | (typeof freeAgents)[number]) =>
		wrappedPlayerNameLabels({
			pid: p.pid,
			injury: p.injury,
			skills: p.ratings.skills,
			firstName: p.firstName,
			firstNameShort: p.firstNameShort,
			lastName: p.lastName,
		});

	const twoWayRows = twoWay.map((p) => ({
		key: p.pid,
		data: [
			nameCell(p),
			p.ratings.pos,
			p.age,
			p.ratings.ovr,
			p.ratings.pot,
			`${p.gp} of ${maxGames}`,
			p.contract.exp,
			<div className="btn-group">
				<button
					className="btn btn-light-bordered btn-xs"
					disabled={processing || numStandard >= maxRosterSize}
					title={
						numStandard >= maxRosterSize
							? "Your standard roster is full"
							: "Sign him to a standard contract at the minimum salary"
					}
					onClick={() => run(() => toWorker("main", "convertTwoWay", p.pid))}
				>
					Convert
				</button>
			</div>,
		],
	}));

	const freeAgentRows = freeAgents.map((p) => ({
		key: p.pid,
		data: [
			nameCell(p),
			p.ratings.pos,
			p.age,
			p.ratings.ovr,
			p.ratings.pot,
			<div className="btn-group">
				{[1, 2].map((length) => (
					<button
						key={length}
						className="btn btn-light-bordered btn-xs"
						disabled={processing || twoWay.length >= maxTwoWay}
						onClick={() =>
							run(() => toWorker("main", "signTwoWay", { pid: p.pid, length }))
						}
					>
						{length} yr
					</button>
				))}
			</div>,
		],
	}));

	return (
		<>
			<p>
				A team can have {maxTwoWay} two-way players on top of its standard
				roster. They are paid half the minimum contract, don't count against the
				salary cap, and can only sign if they are in their fourth NBA season or
				earlier. A two-way player can be active for {maxGames} games, or{" "}
				{maxGamesShortRoster} for all of them combined if you have fewer than{" "}
				{fullStandardRoster} standard players, and can't play in the playoffs.
				Convert one to a standard contract to keep him through the playoffs.
			</p>
			<p>
				Two-way players: <b>{twoWay.length}</b> of {maxTwoWay}. Standard roster:{" "}
				<b>{numStandard}</b> of {maxRosterSize}. Two-way salary is{" "}
				{helpers.formatCurrency(twoWaySalary, "M")}.
			</p>

			<h2>Your two-way players</h2>
			<DataTable
				cols={[
					...baseCols,
					{ title: "Games Used", desc: "Active games so far this season" },
					{ title: "Exp" },
					{ title: "", sortSequence: [] as ("asc" | "desc")[] },
				]}
				defaultSort={[3, "desc"]}
				name="TwoWayPlayers"
				rows={twoWayRows}
			/>

			<h2 className="mt-4">Free agents who can sign a two-way contract</h2>
			<DataTable
				cols={[
					...baseCols,
					{ title: "Sign", sortSequence: [] as ("asc" | "desc")[] },
				]}
				defaultSort={[3, "desc"]}
				name="TwoWayFreeAgents"
				rows={freeAgentRows}
			/>
		</>
	);
};

export default TwoWay;
