import type { Code, Tokenizer } from "micromark-util-types";
import type {} from "micromark-extension-math";
import type {} from "remark-parse";
import remarkMath from "remark-math";
import type { Processor } from "unified";

const dollar = 36;
const backslash = 92;

function isLineEnd(code: Code) {
  // Micromark represents CR, LF, and CRLF with codes below -2.
  return code === null || code < -2;
}

function isSpace(code: Code) {
  return code === 32 || code === -1 || code === -2;
}

const tokenizeInlineMath: Tokenizer = (effects, ok, nok) => {
  let escaped = false;
  let endsWithSpace = false;

  return open;

  function open(code: Code) {
    effects.enter("mathText");
    effects.enter("mathTextSequence");
    effects.consume(code);
    effects.exit("mathTextSequence");
    return startExpression;
  }

  function startExpression(code: Code) {
    if (isLineEnd(code) || isSpace(code) || code === dollar) return nok(code);
    effects.enter("mathTextData");
    return expression(code);
  }

  function expression(code: Code) {
    if (isLineEnd(code)) return nok(code);
    if (code === dollar && !escaped) {
      if (endsWithSpace) return nok(code);
      effects.exit("mathTextData");
      effects.enter("mathTextSequence");
      effects.consume(code);
      effects.exit("mathTextSequence");
      return close;
    }

    endsWithSpace = isSpace(code);
    escaped = code === backslash && !escaped;
    effects.consume(code);
    return expression;
  }

  function close(code: Code) {
    // A dollar followed by a digit can start a price. Leave longer runs to remark-math.
    if (code === dollar || (code !== null && code >= 48 && code <= 57)) return nok(code);
    effects.exit("mathText");
    return ok(code);
  }
};

// Use remark-math's AST handlers and display syntax with stricter single-dollar boundaries.
export function remarkChatMath(this: Processor) {
  remarkMath.call(this, { singleDollarTextMath: false });
  this.data("micromarkExtensions")?.push({
    text: {
      [dollar]: {
        name: "chatInlineMath",
        previous(code) {
          return code !== dollar || this.events.at(-1)?.[1].type === "characterEscape";
        },
        tokenize: tokenizeInlineMath,
      },
    },
  });
}
