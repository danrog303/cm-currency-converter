const SHOPPING_CART_SECTION_PATH = /^\/[^/]+\/[^/]+\/ShoppingCart(\/.*)?$/

export const isShoppingCartSection = (pathname: string) =>
  SHOPPING_CART_SECTION_PATH.test(pathname)
