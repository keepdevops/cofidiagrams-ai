// What Fix / Convert shows before anything is loaded.
export const SAMPLE = `# Design Notes

Generate-from-text prompts (run "Generate from text" mode):

\`\`\`diagram:sequence
User logs in, the app validates against the database, then returns a session token.
\`\`\`

<!-- diagram(component): a frontend editor and preview talking to a PlantUML server -->

An existing diagram to convert (Format / Type modes):

\`\`\`mermaid
sequenceDiagram
  participant U as User
  participant A as App
  U->>A: login(creds)
  A-->>U: token
\`\`\`
`;
