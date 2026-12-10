import { createElement, type ReactNode } from "react";

/*
 * Test stand-in for react-native-svg: its package resolves native component specs that cannot load
 * under jsdom, so tests render the same elements as plain DOM SVG.
 */
type Props = Record<string, unknown> & { children?: ReactNode };

function element(tag: string) {
  return function SvgElement({ children, ...props }: Props) {
    return createElement(tag, props, children);
  };
}

const Svg = element("svg");
export default Svg;
export { Svg };
export const G = element("g");
export const Path = element("path");
export const Ellipse = element("ellipse");
