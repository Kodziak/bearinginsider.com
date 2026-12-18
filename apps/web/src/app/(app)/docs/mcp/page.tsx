import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DocsBody, Code, LINK, List, Mono, P, Section, Table } from '@/components/docs/parts';
import { MCP_PROMPTS, MCP_TOOLS } from '@/components/docs/mcp-tools';
import { PageHeader } from '@/components/page-header';
import {
  CLAUDE_CONNECTOR_URL,
  MCP_DOCS_ON,
  MCP_PACKAGE,
  MCP_STDIO_PUBLISHED,
  MCP_URL,
} from '@/lib/docs-flags';
import { pageMetadata } from '@/lib/seo';
import { SITE_URL } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'MCP server: tokenized yield data for AI agents',
  description:
    'A remote, read-only MCP server for Claude, ChatGPT, Cursor and other clients: vaults, markets, incidents and benchmarks, each with its source and as-of time.',
  path: '/docs/mcp',
});

const NAV = [
  { href: '#what', label: 'What it is' },
  { href: '#install', label: 'Install' },
  { href: '#tools', label: 'Tools' },
  { href: '#prompts', label: 'Prompts' },
  { href: '#limits', label: 'Limits' },
  { href: '#advice', label: 'Facts, not advice' },
];

function Client({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <div className="mt-6">
      <h3 id={id} className="scroll-mt-8 text-[17px] font-medium tracking-[-0.01em] text-ink">
        {title}
      </h3>
      {children}
    </div>
  );
}

export default function McpDocsPage() {
  if (!MCP_DOCS_ON) notFound();
  return (
    <>
      <PageHeader
        exports={false}
        title="MCP server"
        subtitle="The same facts as the API, for AI assistants"
      />
      <DocsBody nav={NAV}>
        <Section id="what" title="What it is">
          <P>
            The Model Context Protocol (MCP) lets an assistant call tools. BearingInsider runs a
            remote server, so there is nothing to install: add the URL to your client.
          </P>
          <Code label="MCP server URL">{MCP_URL}</Code>
          <P>
            In Claude, add it from the connector directory:{' '}
            <a href={CLAUDE_CONNECTOR_URL} target="_blank" rel="noopener" className={LINK}>
              BearingInsider in Claude
            </a>
            .
          </P>
          <List>
            <li>Transport: Streamable HTTP. The server is stateless and read-only.</li>
            <li>
              No sign-in, no key needed. If you already have a key, add <Mono>?key=YOUR_KEY</Mono>{' '}
              to the URL, because hosted clients cannot send custom headers. A key moves the limit
              from your IP to the key.
            </li>
            <li>
              Tools read the same data as the{' '}
              <Link href="/docs/api" className={LINK}>
                API
              </Link>
              . Every result carries its source and as-of time.
            </li>
          </List>
        </Section>

        <Section id="install" title="Install">
          <Client id="claude" title="Claude.ai and Claude Desktop">
            <P>
              BearingInsider is listed in Claude&rsquo;s connector directory. Open{' '}
              <a href={CLAUDE_CONNECTOR_URL} target="_blank" rel="noopener" className={LINK}>
                BearingInsider in Claude
              </a>{' '}
              and choose Connect. No sign-in step follows. On team and enterprise plans an owner
              adds the connector first.
            </P>
            <P>
              Or add it by hand: open Settings, then Connectors, choose Add custom connector, paste
              the URL and name it BearingInsider.
            </P>
            <Code label="Custom connector URL">{MCP_URL}</Code>
          </Client>
          <Client id="claude-code" title="Claude Code">
            <Code label="Claude Code command">{`claude mcp add --transport http bearinginsider ${MCP_URL}`}</Code>
          </Client>
          <Client id="cursor" title="Cursor">
            <P>
              Add this to <Mono>.cursor/mcp.json</Mono> in the project, or to{' '}
              <Mono>~/.cursor/mcp.json</Mono> for every project.
            </P>
            <Code label="Cursor config">{`{
  "mcpServers": {
    "bearinginsider": {
      "url": "${MCP_URL}"
    }
  }
}`}</Code>
          </Client>
          <Client id="vscode" title="VS Code">
            <P>
              Add this to <Mono>.vscode/mcp.json</Mono>.
            </P>
            <Code label="VS Code config">{`{
  "servers": {
    "bearinginsider": {
      "type": "http",
      "url": "${MCP_URL}"
    }
  }
}`}</Code>
          </Client>
          <Client id="chatgpt" title="ChatGPT">
            <P>
              Turn on developer mode in ChatGPT&rsquo;s settings (under Connectors, Advanced), then
              create a connector with the URL above and no authentication. Menu names change, so
              check OpenAI&rsquo;s current instructions if a step differs. Developer-mode connectors
              are not available on every plan.
            </P>
          </Client>
          <Client id="windsurf" title="Windsurf">
            <P>
              Add this to <Mono>~/.codeium/windsurf/mcp_config.json</Mono>, or use the MCP
              marketplace panel and choose a custom server.
            </P>
            <Code label="Windsurf config">{`{
  "mcpServers": {
    "bearinginsider": {
      "serverUrl": "${MCP_URL}"
    }
  }
}`}</Code>
          </Client>
          <Client id="stdio" title="Local server over stdio">
            <P>
              For clients without remote MCP support there is a local stdio server with the same
              tools.{' '}
              {MCP_STDIO_PUBLISHED ? null : (
                <strong className="font-medium text-ink">Coming soon: not published yet.</strong>
              )}
            </P>
            <Code label="Local stdio command">{`npx -y ${MCP_PACKAGE}`}</Code>
          </Client>
        </Section>

        <Section id="tools" title="Tools">
          <P>
            All tools are read-only. Lists are capped, and each says how many results were left out.
            A <Mono>null</Mono> value means unknown, not zero.
          </P>
          <Table
            caption="MCP tools"
            head={['Tool', 'API', 'Purpose']}
            rows={MCP_TOOLS.map((t) => ({
              key: t.name,
              name: t.name,
              type: t.api,
              text: t.purpose,
            }))}
          />
        </Section>

        <Section id="prompts" title="Prompts">
          <P>Two prompts ship with the server. Clients show them as shortcuts.</P>
          <Table
            caption="MCP prompts"
            head={['Prompt', 'Title', 'What it does']}
            rows={MCP_PROMPTS.map((p) => ({
              key: p.name,
              name: p.name,
              type: p.title,
              text: p.purpose,
            }))}
          />
        </Section>

        <Section id="limits" title="Limits">
          <P>
            20 requests a minute per IP, the same as the API. Hosted clients such as Claude.ai and
            ChatGPT call from shared addresses, so many users can look like one IP. If you see{' '}
            <Mono>429</Mono> or a rate-limit message, wait a minute and try again. POST bodies are
            capped at 64 KB. Abusive traffic may be throttled or blocked.
          </P>
        </Section>

        <Section id="advice" title="Facts, not advice">
          <P>
            The server returns facts with a source and an as-of time. It does not rate, score or
            recommend products, and nothing it returns is investment advice. Quote the source and
            the time when you pass a figure on, and credit the data as{' '}
            <a href={SITE_URL} className={LINK}>
              Data: BearingInsider
            </a>
            . Some fields from third-party sources can be withheld; see{' '}
            <Link href="/docs/api#attribution" className={LINK}>
              licensing and attribution
            </Link>
            .
          </P>
        </Section>
      </DocsBody>
    </>
  );
}
