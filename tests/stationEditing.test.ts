import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createStationEditHistory,
  applyStationEdit,
  undoStationEdit,
  redoStationEdit,
} from "../src/domain/railway/editing/stationEditing.js";

import type {
  RailwayEditState,
} from "../src/domain/railway/types.js";

function createState(): RailwayEditState {
  return {
    network: {
      nodes: [
        {
          id: "a",
          coordinate: [142.0, 47.0],
        },
        {
          id: "b",
          coordinate: [142.1, 47.0],
        },
      ],
      segments: [],
      lines: [],
    },
    stations: [
      {
        id: "existing-a",
        name: "既設A駅",
        anchor: { type: "node", nodeId: "a" },
        placement: "existing",
      },
      {
        id: "existing-b",
        name: "既設B駅",
        anchor: { type: "node", nodeId: "b" },
        placement: "existing",
      },
    ],
  };
}

test("複数の仮設置駅を保持できる", () => {
  let history = createStationEditHistory(createState());

  for (const id of ["draft-a", "draft-b"]) {
    history = applyStationEdit(history, {
      type: "add-draft",
      station: {
        id,
        name: id,
        anchor: { type: "node", nodeId: "a" },
      },
    });
  }

  assert.equal(
    history.present.data.stations.filter(
      (station) => station.placement === "draft",
    ).length,
    2,
  );

  history = applyStationEdit(history, {
    type: "resolve-placement",
    stationId: "draft-a",
    confirm: true,
    name: "新設A駅",
  });

  assert.equal(
    history.present.data.stations.find(
      (station) => station.id === "draft-a",
    )?.placement,
    "planned",
  );

  assert.equal(
    history.present.data.stations.find(
      (station) => station.id === "draft-a",
    )?.name,
    "新設A駅",
  );

  assert.equal(
    history.present.data.stations.find(
      (station) => station.id === "draft-b",
    )?.placement,
    "draft",
  );
});

test("仮設置の一括確定とUndo/Redoに対応する", () => {
  let history = createStationEditHistory(createState());

  for (const id of ["draft-a", "draft-b"]) {
    history = applyStationEdit(history, {
      type: "add-draft",
      station: {
        id,
        name: id,
        anchor: { type: "node", nodeId: "a" },
      },
    });
  }

  history = applyStationEdit(history, {
    type: "resolve-placement",
    confirm: true,
  });

  assert.equal(
    history.present.data.stations.filter(
      (station) => station.placement === "planned",
    ).length,
    2,
  );

  history = undoStationEdit(history);

  assert.equal(
    history.present.data.stations.filter(
      (station) => station.placement === "draft",
    ).length,
    2,
  );

  history = redoStationEdit(history);

  assert.equal(
    history.present.data.stations.filter(
      (station) => station.placement === "planned",
    ).length,
    2,
  );
});

test("仮設置をキャンセルしてもUndoで復元できる", () => {
  let history = createStationEditHistory(createState());

  history = applyStationEdit(history, {
    type: "add-draft",
    station: {
      id: "draft-a",
      name: "仮設置駅",
      anchor: { type: "node", nodeId: "a" },
    },
  });

  history = applyStationEdit(history, {
    type: "resolve-placement",
    confirm: false,
  });

  assert.equal(history.present.data.stations.length, 2);

  history = undoStationEdit(history);

  assert.equal(history.present.data.stations.length, 3);
  assert.equal(history.present.data.stations.at(-1)?.placement, "draft");
});

test("仮削除では駅本体を削除しない", () => {
  let history = createStationEditHistory(createState());

  history = applyStationEdit(history, {
    type: "mark-deletion",
    stationId: "existing-a",
  });

  assert.equal(history.present.data.stations.length, 2);
  assert.deepEqual(history.present.pendingDeletionIds, ["existing-a"]);
});

test("仮削除を個別キャンセルできる", () => {
  let history = createStationEditHistory(createState());

  for (const stationId of ["existing-a", "existing-b"]) {
    history = applyStationEdit(history, {
      type: "mark-deletion",
      stationId,
    });
  }

  history = applyStationEdit(history, {
    type: "resolve-deletion",
    stationId: "existing-a",
    confirm: false,
  });

  assert.deepEqual(history.present.pendingDeletionIds, ["existing-b"]);
  assert.equal(history.present.data.stations.length, 2);
});

test("一括削除をUndoすると仮削除状態に戻る", () => {
  let history = createStationEditHistory(createState());

  for (const stationId of ["existing-a", "existing-b"]) {
    history = applyStationEdit(history, {
      type: "mark-deletion",
      stationId,
    });
  }

  history = applyStationEdit(history, {
    type: "resolve-deletion",
    confirm: true,
  });

  assert.equal(history.present.data.stations.length, 0);
  assert.equal(history.present.pendingDeletionIds.length, 0);

  history = undoStationEdit(history);

  assert.equal(history.present.data.stations.length, 2);
  assert.deepEqual(
    history.present.pendingDeletionIds,
    ["existing-a", "existing-b"],
  );

  history = redoStationEdit(history);

  assert.equal(history.present.data.stations.length, 0);
});

test("仮削除中の駅は名前を変更できない", () => {
  let history = createStationEditHistory(createState());

  history = applyStationEdit(history, {
    type: "mark-deletion",
    stationId: "existing-a",
  });

  const unchanged = applyStationEdit(history, {
    type: "rename",
    stationId: "existing-a",
    name: "変更後",
  });

  assert.equal(unchanged, history);
});

test("駅名変更をUndo/Redoできる", () => {
  let history = createStationEditHistory(createState());

  history = applyStationEdit(history, {
    type: "rename",
    stationId: "existing-a",
    name: "改称後",
  });

  assert.equal(history.present.data.stations[0].name, "改称後");

  history = undoStationEdit(history);

  assert.equal(history.present.data.stations[0].name, "既設A駅");

  history = redoStationEdit(history);

  assert.equal(history.present.data.stations[0].name, "改称後");
});

test("駅統合をUndo/Redoできる", () => {
  const initial = createStationEditHistory(createState());

  let history = applyStationEdit(initial, {
    type: "merge-stations",
    stationIds: ["existing-a", "existing-b"],
    groupId: "group-1",
    name: "統合駅",
  });

  assert.ok(
    history.present.data.stations.every(
      (station) => station.groupId === "group-1",
    ),
  );
  assert.ok(
    history.present.data.stations.every(
      (station) => station.name === "統合駅",
    ),
  );
  assert.equal(
    history.present.data.network,
    initial.present.data.network,
  );

  history = undoStationEdit(history);

  assert.deepEqual(
    history.present.data.stations,
    initial.present.data.stations,
  );

  history = redoStationEdit(history);

  assert.ok(
    history.present.data.stations.every(
      (station) => station.groupId === "group-1",
    ),
  );
});

test("駅分割をUndo/Redoできる", () => {
  let history = createStationEditHistory(createState());

  history = applyStationEdit(history, {
    type: "merge-stations",
    stationIds: ["existing-a", "existing-b"],
    groupId: "group-1",
  });

  history = applyStationEdit(history, {
    type: "split-station-group",
    stationId: "existing-a",
  });

  assert.ok(
    history.present.data.stations.every(
      (station) => station.groupId === undefined,
    ),
  );

  history = undoStationEdit(history);

  assert.ok(
    history.present.data.stations.every(
      (station) => station.groupId === "group-1",
    ),
  );

  history = redoStationEdit(history);

  assert.ok(
    history.present.data.stations.every(
      (station) => station.groupId === undefined,
    ),
  );
});

test("統合駅の一部を削除してもUndoでグループを復元できる", () => {
  let history = createStationEditHistory(createState());

  history = applyStationEdit(history, {
    type: "merge-stations",
    stationIds: ["existing-a", "existing-b"],
    groupId: "group-1",
  });

  history = applyStationEdit(history, {
    type: "mark-deletion",
    stationId: "existing-a",
  });

  assert.equal(
    history.present.data.stations[1].groupId,
    "group-1",
  );

  history = applyStationEdit(history, {
    type: "resolve-deletion",
    stationId: "existing-a",
    confirm: true,
  });

  assert.equal(history.present.data.stations.length, 1);
  assert.equal(
    history.present.data.stations[0].groupId,
    undefined,
  );

  history = undoStationEdit(history);

  assert.equal(history.present.data.stations.length, 2);
  assert.ok(
    history.present.data.stations.every(
      (station) => station.groupId === "group-1",
    ),
  );
});

test("仮削除中は駅を統合できない", () => {
  let history = createStationEditHistory(createState());

  history = applyStationEdit(history, {
    type: "mark-deletion",
    stationId: "existing-a",
  });

  const unchanged = applyStationEdit(history, {
    type: "merge-stations",
    stationIds: ["existing-a", "existing-b"],
    groupId: "group-1",
  });

  assert.equal(unchanged, history);
});