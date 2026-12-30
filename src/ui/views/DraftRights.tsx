import { useState } from "react";
import type { View } from "../../common/types.ts";
import { DataTable } from "../components/DataTable/index.tsx";
import { wrappedPlayerNameLabels } from "../components/PlayerNameLabels.tsx";
import useTitleBar from "../hooks/useTitleBar.tsx";
import { helpers } from "../util/helpers.ts";
import { showNotification } from "../util/showNotification.ts";
import { toWorker } from "../util/toWorker.ts";

const cols = [
	{ title: "Name" },
	{ title: "Pos" },
	{ title: "Age" },
	{ title: "Ovr", desc: "Overall rating" },
	{ title: "Pot", desc: "Potential" },
	{ title: "Drafted", desc: "Draft year, round and pick" },
	{ title: "Status" },
	{
		title: "Cap Hold",
		desc: "Space this unsigned first round pick takes up under the salary cap until he signs",
	},
	{ title: "Rights Until", desc: "Draft rights are lost after this season" },
	{ title: "", sortSequence: [] as ("asc" | "desc")[] },
];

const DraftRights = ({
	capHold,
	players,
	rightsActive,
}: View<"draftRights">) => {
	useTitleBar({ title: "Draft Rights" });

	const [processing, setProcessing] = useState(false);

	const run = async (
		action: "signDraftRights" | "renounceDraftRights" | "signDraftRightsTwoWay",
		pid: number,
	) => {
		setProcessing(true);
		try {
			if (action === "signDraftRightsTwoWay") {
				await toWorker("main", "signDraftRights", { pid, twoWay: true });
			} else {
				await toWorker("main", action, pid);
			}
		} catch (error) {
			showNotification({
				type: "error",
				text: error instanceof Error ? error.message : "Something went wrong",
			});
		}
		setProcessing(false);
	};

	const rows = players.map((p) => {
		return {
			key: p.pid,
			data: [
				wrappedPlayerNameLabels({
					pid: p.pid,
					injury: p.injury,
					skills: p.ratings.skills,
					firstName: p.firstName,
					firstNameShort: p.firstNameShort,
					lastName: p.lastName,
				}),
				p.ratings.pos,
				p.age,
				p.ratings.ovr,
				p.ratings.pot,
				`${p.draft.year}, round ${p.draft.round}, pick ${p.draft.pick}`,
				p.underContract
					? `Playing abroad through ${p.intlThrough}`
					: "Free to sign",
				p.capHold > 0 ? helpers.formatCurrency(p.capHold, "M") : "",
				p.lapseSeason,
				<div className="btn-group">
					<button
						className="btn btn-light-bordered btn-xs"
						disabled={processing || p.underContract}
						title={
							p.underContract
								? "He is still under contract with a team abroad"
								: "Sign him to the rookie scale contract for his draft position"
						}
						onClick={() => run("signDraftRights", p.pid)}
					>
						Sign
					</button>
					<button
						className="btn btn-light-bordered btn-xs"
						disabled={processing || p.underContract}
						title="Sign him to a two-way contract. Doesn't count against the cap or standard roster."
						onClick={() => run("signDraftRightsTwoWay", p.pid)}
					>
						Two-way
					</button>
					<button
						className="btn btn-light-bordered btn-xs"
						disabled={processing}
						title="Give up your rights. He becomes a free agent."
						onClick={() => run("renounceDraftRights", p.pid)}
					>
						Renounce
					</button>
				</div>,
			],
		};
	});

	return (
		<>
			{!rightsActive ? (
				<p className="alert alert-warning">
					Draft rights only apply with NBA-Style Trade Rules and a soft cap.
					Without them, every drafted player is signed right away.
				</p>
			) : (
				<p>
					These are drafted players your team has not signed. They are not on
					your roster, and their rights can be traded. Unsigned first round
					picks take up cap space until they sign (currently{" "}
					<b>{helpers.formatCurrency(capHold, "M")}</b>). Rights are lost one
					year after the draft, or one year after a foreign contract ends.
				</p>
			)}

			<DataTable
				cols={cols}
				defaultSort={[5, "asc"]}
				name="DraftRights"
				rows={rows}
			/>
		</>
	);
};

export default DraftRights;
