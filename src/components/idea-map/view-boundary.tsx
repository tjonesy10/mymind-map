"use client";

import { Component, type ReactNode } from "react";

type Props = { children: ReactNode; onError: (error: Error) => void };
type State = { failed: boolean };

/** Catches a crash in the graph view, so one bad view can't take down the page. */
export class ViewBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** True when the browser can draw WebGL, which the 3D view needs. */
export function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}
