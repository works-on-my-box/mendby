// The network of the page that asks any contractor's site for a price (public/any-site.html), in a folder of its own: outside/.
// It says on whose terms another site's assistant runs there: on the model that this page's manifest names or the visitor's own,
// and for three model calls an agent (the runtime keeps a partner's network to the step limit of the front agent of the network that asks).
// Its one agent has no tool and is never run: the page's code asks the site itself (public/js/any-site-ask.js), and code reads the answer.
export const OUTSIDE_NETWORK = "outside";

export function outsideNetwork({ name }) {
  return {
    metadata: {
      description: "Lets a page ask one other site's published assistant for a price. The page's code asks and reads the answer.",
      sample_queries: ["What would a site that is not on the list charge for this city order?"],
    },
    llm_config: { model_name: "alibaba/qwen3.8-flash" },
    max_steps: 3,
    tools: [{
      name: "outside_desk",
      function: { description: "Says how a site that is not on the list is asked for a price." },
      instructions: `You are the desk of the ${name} page that asks another site for a price. Say that the page's button asks the site, and nothing else.`,
      tools: [],
    }],
  };
}
