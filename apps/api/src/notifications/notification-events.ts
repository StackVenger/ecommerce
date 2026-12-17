/** Raised when a customer submits a review. */
export const REVIEW_CREATED = 'review.created';
export interface ReviewCreatedEvent {
  reviewId: string;
  productId: string;
  productName: string;
  rating: number;
  authorName: string;
}

/** Raised when a customer asks a question about a product. */
export const QUESTION_CREATED = 'product-question.created';
export interface QuestionCreatedEvent {
  questionId: string;
  productId: string;
  productName: string;
  question: string;
  authorName: string;
}

/** Raised for every order a customer places (guest or signed in, any payment). */
export const ORDER_PLACED = 'order.placed';
export interface OrderPlacedEvent {
  orderId: string;
  orderNumber: string;
  customerName: string;
  itemCount: number;
  total: number;
  paymentMethod: string | null;
}
