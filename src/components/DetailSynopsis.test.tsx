import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { DetailSynopsis } from "./DetailSynopsis";
it("shows the complete synopsis without a disclosure or a second dialog", () => {
  const text = "The opening of the story.\n\nThe final paragraph stays available without another click.";
  render(<DetailSynopsis title="Story" text={text} full />);
  expect(screen.getByText("The final paragraph stays available without another click.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Full synopsis" })).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps extra genres available without wrapping the collapsed spotlight rows", () => {
  render(<DetailSynopsis title="Story" text="" genres={["Fantasy", "Drama", "Adventure", "Mystery"]} compact expandable />);
  expect(screen.queryByText("Mystery")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "+1 more" }));
  expect(screen.getByText("Mystery")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Show less" }));
  expect(screen.queryByText("Mystery")).not.toBeInTheDocument();
});
