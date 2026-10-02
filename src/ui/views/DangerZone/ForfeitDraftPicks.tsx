import { useState, type SubmitEvent } from "react";
import { useLocal } from "../../util/local.ts";
import { showNotification } from "../../util/showNotification.ts";
import { toWorker } from "../../util/toWorker.ts";

const ForfeitDraftPicks = ({ godMode }: { godMode: boolean }) => {
	const { season, teamInfoCache, userTid } = useLocal([
		"season",
		"teamInfoCache",
		"userTid",
	]);

	const [tid, setTid] = useState<number | undefined>();
	const [firstSeason, setFirstSeason] = useState(String(season + 1));
	const [lastSeason, setLastSeason] = useState(String(season + 1));
	const [round, setRound] = useState("1");
	const [reason, setReason] = useState("");
	const [forfeiting, setForfeiting] = useState(false);

	const selectedTid = tid ?? userTid;

	const handleSubmit = async (event: SubmitEvent) => {
		event.preventDefault();
		setForfeiting(true);

		try {
			await toWorker("main", "forfeitDraftPicks", {
				originalTid: selectedTid,
				firstSeason: Number.parseInt(firstSeason),
				lastSeason: Number.parseInt(lastSeason),
				rounds: [Number.parseInt(round)],
				reason,
			});

			showNotification({
				type: "success",
				text: "Draft picks forfeited.",
			});
		} catch (error) {
			showNotification({
				type: "error",
				text: error instanceof Error ? error.message : "Something went wrong",
			});
		}

		setForfeiting(false);
	};

	return (
		<div className="mt-5">
			<h2>Forfeit draft picks</h2>

			<p>
				Take away a team's draft picks as a penalty. This also applies to picks
				that haven't been created yet, like seasons further in the future than
				are currently tradable. A forfeited pick is removed even if it was
				already traded to another team. It is logged as a league discipline
				event.
			</p>

			<form onSubmit={handleSubmit}>
				<div className="row g-2 mb-2">
					<div className="col-sm-6">
						<label className="form-label" htmlFor="forfeit-team">
							Team
						</label>
						<select
							id="forfeit-team"
							className="form-select"
							disabled={!godMode}
							value={selectedTid}
							onChange={(event) => {
								setTid(Number.parseInt(event.target.value));
							}}
						>
							{teamInfoCache.map((t, i) =>
								t.disabled ? null : (
									<option key={i} value={i}>
										{t.region} {t.name}
									</option>
								),
							)}
						</select>
					</div>
					<div className="col-sm-2">
						<label className="form-label" htmlFor="forfeit-round">
							Round
						</label>
						<input
							id="forfeit-round"
							className="form-control"
							type="number"
							min="1"
							disabled={!godMode}
							value={round}
							onChange={(event) => {
								setRound(event.target.value);
							}}
						/>
					</div>
					<div className="col-sm-2">
						<label className="form-label" htmlFor="forfeit-first-season">
							From
						</label>
						<input
							id="forfeit-first-season"
							className="form-control"
							type="number"
							disabled={!godMode}
							value={firstSeason}
							onChange={(event) => {
								setFirstSeason(event.target.value);
							}}
						/>
					</div>
					<div className="col-sm-2">
						<label className="form-label" htmlFor="forfeit-last-season">
							To
						</label>
						<input
							id="forfeit-last-season"
							className="form-control"
							type="number"
							disabled={!godMode}
							value={lastSeason}
							onChange={(event) => {
								setLastSeason(event.target.value);
							}}
						/>
					</div>
				</div>
				<div className="mb-2">
					<label className="form-label" htmlFor="forfeit-reason">
						Reason
					</label>
					<input
						id="forfeit-reason"
						className="form-control"
						type="text"
						disabled={!godMode}
						value={reason}
						onChange={(event) => {
							setReason(event.target.value);
						}}
					/>
				</div>
				<button
					type="submit"
					className="btn btn-god-mode border-0"
					disabled={!godMode || forfeiting}
				>
					Forfeit picks
				</button>
			</form>
		</div>
	);
};

export default ForfeitDraftPicks;
