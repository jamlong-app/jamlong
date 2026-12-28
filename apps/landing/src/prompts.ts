/** The example session with a coding agent, prompt by prompt. */
export const prompts = [
  {
    ask: "Build me a packing floor: a conveyor in, one packer, a dock out.",
    did: "Added a conveyor, a packing table and a dock, and linked them.",
    change: "4 objects added",
  },
  {
    ask: "Orders pile up at the table. Try a second packer.",
    did: "Added a second table with the same work. The line gets shorter.",
    change: "1 object added",
  },
  {
    ask: "Now let a robot stack pallets, and a forklift load the trailer.",
    did: "Shortened the conveyor. Added a robot and a forklift.",
    change: "2 added, 1 changed",
  },
  {
    ask: "Add a rack with stock behind the tables, and keep the conveyor fed.",
    did: "Added a rack, and a forklift that brings goods to the conveyor.",
    change: "2 objects added",
  },
];
