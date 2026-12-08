import { describe, expect, it } from "vitest";

import { describeAssignment, type StaffAssignment } from "./model";

const assignment: StaffAssignment = {
  assignmentId: "a1",
  role: { id: "r1", label: "Branch Manager" },
  scope: { id: "s1", label: "Downtown Branch", kind: "branch", targets: [] },
};

describe("describeAssignment", () => {
  it("makes clear which role applies at which scope", () => {
    expect(describeAssignment(assignment)).toBe("Branch Manager at Downtown Branch");
  });
});
