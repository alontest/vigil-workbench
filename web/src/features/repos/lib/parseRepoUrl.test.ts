import { describe, expect, test } from "vitest";
import { parseRepoUrl } from "./parseRepoUrl";

describe("TC-255 仓库 URL 解析", () => {
  test("TC-255 解析 Codeup 多段 group 路径", () => {
    expect(parseRepoUrl("yunxiao", "https://codeup.aliyun.com/org/group/sub/repo")).toEqual({
      orgId: "org",
      repoIdentifier: "group/sub/repo",
    });
  });

  test("TC-255 解析 GitHub owner/repo", () => {
    expect(parseRepoUrl("github", "https://github.com/owner/repo/tree/main")).toEqual({
      orgId: "owner",
      repoIdentifier: "owner/repo",
    });
  });

  test("TC-255 去掉末尾 .git 后缀", () => {
    expect(parseRepoUrl("yunxiao", "https://codeup.aliyun.com/org/repo.git")).toEqual({
      orgId: "org",
      repoIdentifier: "repo",
    });
    expect(parseRepoUrl("github", "https://github.com/owner/repo.git")).toEqual({
      orgId: "owner",
      repoIdentifier: "owner/repo",
    });
  });

  test("TC-255 接受无协议输入", () => {
    expect(parseRepoUrl("yunxiao", "codeup.aliyun.com/org/repo")).toEqual({
      orgId: "org",
      repoIdentifier: "repo",
    });
    expect(parseRepoUrl("github", "github.com/owner/repo")).toEqual({
      orgId: "owner",
      repoIdentifier: "owner/repo",
    });
  });

  test("TC-255 忽略 query 与 hash", () => {
    expect(
      parseRepoUrl("yunxiao", "https://codeup.aliyun.com/org/repo?ref=main#L1"),
    ).toEqual({ orgId: "org", repoIdentifier: "repo" });
    expect(parseRepoUrl("github", "https://github.com/owner/repo?tab=readme#readme")).toEqual({
      orgId: "owner",
      repoIdentifier: "owner/repo",
    });
  });

  test("TC-255 非仓库 host 返回 null", () => {
    expect(parseRepoUrl("yunxiao", "https://github.com/owner/repo")).toBeNull();
    expect(parseRepoUrl("github", "https://codeup.aliyun.com/org/repo")).toBeNull();
    expect(parseRepoUrl("github", "https://gitlab.com/owner/repo")).toBeNull();
  });

  test("TC-255 畸形或空输入返回 null 且不抛异常", () => {
    expect(parseRepoUrl("github", "")).toBeNull();
    expect(parseRepoUrl("github", "   ")).toBeNull();
    expect(parseRepoUrl("github", "https://")).toBeNull();
    expect(parseRepoUrl("github", "not a url")).toBeNull();
    expect(parseRepoUrl("github", "github.com")).toBeNull();
    expect(parseRepoUrl("yunxiao", "codeup.aliyun.com/orgOnly")).toBeNull();
  });
});
