// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProductItem } from "../merchandising/pickers";
import { HeroProductEditor, type HeroProductClient } from "./HeroProductEditor";
import type { StorefrontContentForm } from "./content-form";

afterEach(cleanup);

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

const products = [
  { id: P1, name: "Relaxed Tapered Jeans", status: "active", styleCode: "JEANS" },
  { id: P2, name: "Everyday Crew Tee", status: "active", styleCode: "TEE" },
] as unknown as ProductItem[];

const baseForm: StorefrontContentForm = {
  layout: "split",
  eyebrow: "",
  title: "",
  subtitle: "",
  ctaLabel: "",
  ctaHref: "",
  image: null,
  imageAlt: "",
  mobileImage: null,
  heroProductId: "",
  heroProductMediaId: "",
  heroProductLabel: "",
  heroProductShowPrice: true,
  featuredHeading: "",
  featuredProductIds: [],
  featuredCollectionIds: [],
};

function Harness({
  client,
  onForm,
  initial = baseForm,
}: {
  client: HeroProductClient;
  onForm: (form: StorefrontContentForm) => void;
  initial?: StorefrontContentForm;
}) {
  const [form, setForm] = useState(initial);
  return (
    <HeroProductEditor
      client={client}
      form={form}
      errors={{}}
      products={{ status: "success", data: products }}
      reloadProducts={() => {}}
      update={(key, value) =>
        setForm((current) => {
          const next = { ...current, [key]: value };
          onForm(next);
          return next;
        })
      }
    />
  );
}

const photo = (id: string, n: number) => ({
  id,
  variantId: null,
  bucket: "product-media",
  path: `t/catalog/${n}.jpg`,
  altText: `Photo ${n}`,
  position: n,
  isPrimary: n === 0,
});

describe("HeroProductEditor", () => {
  it("picks one product, then a photo, tag text and price switch", async () => {
    const listProductMedia = vi.fn(async () => ({
      media: [
        photo("aaaaaaaa-0000-4000-8000-000000000000", 0),
        photo("bbbbbbbb-0000-4000-8000-000000000000", 1),
      ],
    }));
    const onForm = vi.fn();
    render(<Harness client={{ listProductMedia } as HeroProductClient} onForm={onForm} />);

    expect(screen.getByText(/website shows a best seller/)).toBeDefined();
    fireEvent.click(screen.getByTestId(`hero-product-option-${P1}`));
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledWith(P1));

    fireEvent.click(
      await screen.findByTestId("hero-product-photo-bbbbbbbb-0000-4000-8000-000000000000"),
    );
    const label = screen.getByTestId("hero-product-label");
    fireEvent.change(label.querySelector("input") ?? label, { target: { value: "New jeans" } });
    fireEvent.click(screen.getByTestId("hero-product-show-price"));

    expect(onForm.mock.calls.at(-1)?.[0]).toMatchObject({
      heroProductId: P1,
      heroProductMediaId: "bbbbbbbb-0000-4000-8000-000000000000",
      heroProductLabel: "New jeans",
      heroProductShowPrice: false,
    });
  });

  it("switching product replaces the pick and resets the photo", async () => {
    const listProductMedia = vi.fn(async () => ({ media: [] }));
    const onForm = vi.fn();
    render(
      <Harness
        client={{ listProductMedia } as HeroProductClient}
        onForm={onForm}
        initial={{ ...baseForm, heroProductId: P1, heroProductMediaId: "old" }}
      />,
    );
    fireEvent.click(screen.getByTestId(`hero-product-option-${P2}`));
    expect(onForm.mock.calls.at(-1)?.[0]).toMatchObject({
      heroProductId: P2,
      heroProductMediaId: "",
    });
  });
});
