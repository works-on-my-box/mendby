// The network of the page that asks any contractor's site for a price (public/any-site.html), in a folder of its own: outside/.
// It says on whose terms another site's assistant runs there: on the model that this page's manifest names or the visitor's own,
// and for three model calls an agent (the runtime keeps a partner's network to the step limit of the front agent of the network that asks).
// Its one agent is never run: the page's code asks the site itself (public/js/any-site-ask.js), and code reads the answer. Its one
// tool is the other site that the page may ask, CHECKER; the page asks it by code too (public/js/any-site-check.js), for no call of a model.
export const OUTSIDE_NETWORK = "outside";

// Agent Customs, another team's site: it reads the agent files of a site whose address it gets and gives a verdict by its own rules. page:
// where its full report opens; bad: a site of its own that is made to fail, to see a bad verdict.
export const CHECKER = {
  name: "Agent Customs",
  page: "https://montbaga.github.io/agent-customs/",
  network: "agent_customs",
  bad: "https://agent-customs-range.github.io/shady_pizza/shady_pizza",
};

export function outsideNetwork({ name, checker = CHECKER }) {
  const ask = new URL(checker.network, checker.page).href;
  return {
    metadata: {
      description: `Lets a page ask one other site's published assistant for a price, and ${checker.name} to check that site's agent files first. The page's code asks and reads the answers.`,
      sample_queries: ["What would a site that is not on the list charge for this city order?"],
    },
    llm_config: { model_name: "alibaba/qwen3.8-flash" },
    max_steps: 3,
    link_labels: { [ask]: checker.name },
    tools: [{
      name: "outside_desk",
      function: { description: `Says how a site that is not on the list is asked for a price, and has ${checker.name} check a site's agent files.` },
      instructions: `You are the desk of the ${name} page that asks another site for a price. Asked whether a site's agent files are in order, send ${checker.name} the site's address and nothing else, and give its verdict as its words, not as ${name}'s. For a price, say that the page's button asks the site, and nothing else.`,
      tools: [ask],
    }],
  };
}
