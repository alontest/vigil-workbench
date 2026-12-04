export interface ParsedRepoUrl {
  orgId: string;
  repoIdentifier: string;
}

const YUNXIAO_HOST = "codeup.aliyun.com";
const GITHUB_HOST = "github.com";

function splitPath(url: URL): string[] {
  return url.pathname
    .replace(/^\//, "")
    .split("/")
    .filter((segment) => segment.length > 0);
}

function stripTrailingGit(path: string[]): string[] {
  if (path.length === 0) {
    return path;
  }
  const last = path[path.length - 1];
  if (last.toLowerCase().endsWith(".git")) {
    const trimmed = [...path];
    trimmed[trimmed.length - 1] = last.slice(0, -4);
    return trimmed;
  }
  return path;
}

function parse(host: string, provider: "yunxiao" | "github", input: string): ParsedRepoUrl | null {
  if (host !== (provider === "yunxiao" ? YUNXIAO_HOST : GITHUB_HOST)) {
    return null;
  }
  const segments = stripTrailingGit(splitPath(new URL(input)));
  if (provider === "yunxiao") {
    if (segments.length < 2) {
      return null;
    }
    return {
      orgId: segments[0],
      repoIdentifier: segments.slice(1).join("/"),
    };
  }
  if (segments.length < 2) {
    return null;
  }
  return { orgId: segments[0], repoIdentifier: `${segments[0]}/${segments[1]}` };
}

/**
 * 解析仓库 URL 为 orgId + repoIdentifier。
 * 返回 null 表示无法识别（host 不匹配、缺少 org 或仓库段），不抛异常。
 */
export function parseRepoUrl(
  provider: "yunxiao" | "github",
  url: string,
): ParsedRepoUrl | null {
  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return null;
  }
  // 无协议前缀时补 https:// 再解析；URL 构造失败按 null 处理。
  const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalized);
  } catch {
    return null;
  }
  return parse(parsedUrl.host, provider, normalized);
}
