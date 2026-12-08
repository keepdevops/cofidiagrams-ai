// Inputs for svgOpen.mjs.
export const STATE = `stateDiagram-v2
  [*] --> Idle
  state "Waiting for work" as Idle
  Idle --> Busy : go [ready] / start
  state Busy {
    [*] --> Warm
    Warm --> Run : ok
    Run --> [*]
  }
  Busy --> Pick : done
  Pick --> Idle : again
  Pick --> [*]
  Idle --> Idle : tick
  note right of Idle : hello`;

export const FLOW = `flowchart LR
  A[Start here] --> B{Is it ok?}
  B -->|yes| C([Done])
  B -- no --> D[(Store)]
  D -.-> A
  A ==> A
  subgraph G [My group]
    C --- E((Ring))
    subgraph H
      F
    end
  end
  E --> H
  E <--> F`;

// The shape of a "mercat" SVG whose renderer misread PlantUML declarations.
const box = (id, x, y, lines) => `<g class="m-node m-node--rounded" id="p__node__${id}" data-role="vertex">
<rect x="${x}" y="${y}" width="200" height="40" class="m-shape"/>
<text x="${x + 100}" y="${y + 20}">${lines.length > 1 ? lines.map((l) => `<tspan>${l}</tspan>`).join('') : lines[0]}</text></g>`;

export const MERCAT = `<svg xmlns="http://www.w3.org/2000/svg" id="p__root" width="700" height="500" data-diagram-type="state">
<g class="mercat mercat-state">
<g class="m-node m-group" id="p__group___22Normal_20Operation_22_20as_20Op" data-role="container">
<rect x="300" y="20" width="360" height="200" class="m-shape"/><text x="310" y="60">"A title drawn for a nested group" as Inner</text><text x="310" y="30">"Normal Operation" as Op</text></g>
<g class="m-node m-edge" id="p__edge___5fstart__Op__0" data-role="connector"><path d="M 100 60 L 100 300"/></g>
<g class="m-node m-edge" id="p__edge__Net__Net__0" data-role="connector"><path d="M 150 420 L 170 440"/></g>
<g class="m-node m-node--state-start" id="p__node___5fstart" data-role="vertex"><circle cx="100" cy="50" r="12"/></g>
${box('_22Net_20Up_22_20as_20Net_20_3a_20sleep', 330, 80, ['"Net Up" as Net : sleep 10s', '(settle)'])}
${box('Op', 20, 300, ['Op'])}
${box('Net', 20, 400, ['Net'])}
<g class="m-edge-label"><text x="100" y="180">boot</text></g>
<g class="m-edge-label"><text x="160" y="430"><tspan>tick</tspan><tspan>again</tspan></text></g>
</g></svg>`;
