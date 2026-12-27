// One city order read into a visitor's own price list: the one model call that a contractor's assistant makes first when the
// board asks it for an offer. Its rules, its action and the request are the ones a real run has. The rules are the contractor
// template's own file (network.mjs), and so is the action (contractor-offers.js: the template's offers.js, which site/build.mjs
// fills in as the build of a contractor's site does). Only the list is the visitor's.
//
// The same module runs in the browser and in Node, from a built site.
import { declineOf } from "../parties/lib/contractor.js";
import { network, offerAction, priceList } from "../parties/templates/contractor/network.mjs";
import { AgentNetwork } from "../runtime/kernel.js";
import { effectiveModel } from "../runtime/model.js";
import { schemaFor } from "../runtime/runner.js";
import { OFFER_ACTION, OFFER_DESCRIPTION, OFFER_SCHEMA } from "./contractor-offers.js";

const TOOL = `website_${OFFER_ACTION}`;
// The order comes here without its place and its date, and the assistant's action asks for both: they say nothing of the work.
const BOROUGH = "BROOKLYN";
const DAYS = 30;

// The call for this contractor and this order: { model, messages, tools } of LlmClient.chat. party: a profile such as partyOf
// makes (price-list-party.js); model: the visitor's own choice, or "" for the one the contractors' sites run on.
export function callFor(party, order, model = "") {
  const net = new AgentNetwork(network(party), party.network);
  const desk = net.getAgentSpec(net.findFrontMan());
  const { trade } = offerAction(party);
  const lines = { ...OFFER_SCHEMA.properties[trade], enum: [...party.trades, declineOf(party)],
    description: `The kind of work, by this site's own price list. ${priceList(party).map((line) => `${line}.`).join(" ")}` };
  const by = new Date(Date.now() + DAYS * 86_400_000).toISOString().slice(0, 10);
  return {
    model: effectiveModel(model, desk.llm_config?.model_name),
    messages: [
      { role: "system", content: desk.instructions.trim() },
      { role: "user", content: `Sealed offer in ${BOROUGH}, correct by ${by}, for this city order: ${order}` },
    ],
    tools: [schemaFor(TOOL, { description: OFFER_DESCRIPTION, parameters: { ...OFFER_SCHEMA, properties: { ...OFFER_SCHEMA.properties, [trade]: lines } } })],
  };
}

// What the assistant chose, from the model's answer: { trade } is a line of the list by its code, { declined: true } none of
// them, and { unclear: true } no word that the list has: the contractor's own server refuses such a one, too.
export function choiceIn({ toolCalls }, party) {
  const call = toolCalls.find(({ function: { name } }) => name === TOOL);
  let trade;
  try {
    trade = JSON.parse(call.function.arguments)[offerAction(party).trade];
  } catch {
    return { unclear: true };
  }
  if (trade === declineOf(party)) return { declined: true };
  return party.trades.includes(trade) ? { trade } : { unclear: true };
}
