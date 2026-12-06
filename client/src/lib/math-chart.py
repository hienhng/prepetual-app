import ast
import json
import math


def evaluate_expression(expression, x, np):
    # Interpret a fixed arithmetic grammar with NumPy operations.
    binary_operators = {
        ast.Add: np.add,
        ast.Sub: np.subtract,
        ast.Mult: np.multiply,
        ast.Div: np.divide,
        ast.Pow: np.float_power,
    }
    unary_operators = {ast.UAdd: np.positive, ast.USub: np.negative}
    function_names = (
        "abs", "sqrt", "exp", "log", "log10", "sin", "cos", "tan",
        "arcsin", "arccos", "arctan", "floor", "ceil",
    )
    functions = {name: getattr(np, name) for name in function_names}
    variables = {"x": x, "pi": np.pi, "e": np.e}

    def visit(node):
        if isinstance(node, ast.Constant) and type(node.value) in (float, int):
            value = float(node.value)
            if math.isfinite(value):
                return value
        if isinstance(node, ast.Name) and node.id in variables:
            return variables[node.id]
        if isinstance(node, ast.BinOp) and type(node.op) in binary_operators:
            return binary_operators[type(node.op)](visit(node.left), visit(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in unary_operators:
            return unary_operators[type(node.op)](visit(node.operand))
        if (
            isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
            and node.func.id in functions and len(node.args) == 1 and not node.keywords
        ):
            return functions[node.func.id](visit(node.args[0]))
        raise ValueError("Unsupported chart expression")

    tree = ast.parse(expression.replace("^", "**"), mode="eval")
    with np.errstate(all="ignore"):
        return np.broadcast_to(visit(tree.body), x.shape)


def compute_chart(spec_json):
    spec = json.loads(spec_json)
    if spec["kind"] == "grouped-bar":
        import pandas as pd

        frame = pd.DataFrame(spec.pop("rows"), columns=["category", "value"])
        grouped = frame.groupby("category", sort=False)["value"].agg(spec.pop("operation"))
        spec.update(kind="bar", values=list(grouped.items()))
    else:
        import numpy as np

        y_domain = spec.get("yDomain")
        x = np.linspace(*spec["xDomain"], num=401)
        for series in spec["series"]:
            y = evaluate_expression(series.pop("expression"), x, np)
            points = [(float(a), float(b) if np.isfinite(b) and abs(b) <= 1e12 else None)
                      for a, b in zip(x, y)]
            if y_domain:
                low, high = y_domain
                # Split the path when two consecutive samples straddle both view bounds.
                for i in range(1, len(points)):
                    before, after = y[i - 1], y[i]
                    if before < low and after > high or before > high and after < low:
                        points[i] = (points[i][0], None)
            series["points"] = points
        spec["kind"] = "line"
    return json.dumps(spec, allow_nan=False)
