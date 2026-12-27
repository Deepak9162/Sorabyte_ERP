/**
 * FeeTransaction Model
 * 
 * Tracks financial transactions for school fees.
 */

const mongoose = require('mongoose');

const feeTransactionSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: [true, 'Student reference is required'],
    },
    amount: {
      type: Number,
      required: [true, 'Payment amount is required'],
      min: [0, 'Amount cannot be negative'],
    },
    type: {
      type: String,
      required: [true, 'Fee type is required (e.g., Tuition, Transport, Exam)'],
      trim: true,
    },
    status: {
      type: String,
      enum: {
        values: ['Paid', 'Pending', 'Failed', 'Reversed'],
        message: 'Status must be Paid, Pending, Failed, or Reversed',
      },
      required: [true, 'Payment status is required'],
      default: 'Pending',
    },
    paymentDate: {
      type: Date,
    },
    dueDate: {
      type: Date,
      required: [true, 'Due date is required'],
    },
    transactionId: {
      type: String,
      unique: true,
      sparse: true, // Allow multiple nulls if not yet paid
    },
    receiptNumber: {
      type: String,
      unique: true,
      sparse: true, // Generated only on successful payment
    },

    month: {
      type: String,
      required: [true, 'Month name is required'],
    },
    academicYear: {
      type: String,
      required: [true, 'Academic year is required'],
    },
    remarks: {
      type: String,
      trim: true,
    },
    paymentMode: {
      type: String,
      default: 'CASH'
    },
    transportAmount: {
      type: Number,
      default: 0,
    },
    customFees: [
      {
        customFeeId: {
          type: mongoose.Schema.Types.ObjectId,
        },
        name: {
          type: String,
          trim: true,
        },
        amount: {
          type: Number,
          default: 0,
        },
        remarks: {
          type: String,
          trim: true,
        },
      },
    ],
    allocations: [
      {
        month: {
          type: String,
          trim: true,
        },
        tuitionBilled: {
          type: Number,
          default: 0,
        },
        transportBilled: {
          type: Number,
          default: 0,
        },
        tuitionAmount: {
          type: Number,
          default: 0,
        },
        transportAmount: {
          type: Number,
          default: 0,
        },
        previouslyPaid: {
          type: Number,
          default: 0,
        },
        remainingDue: {
          type: Number,
          default: 0,
        },
      },
    ],
    balanceDueAfterPayment: {
      type: Number,
      default: 0,
    },
    reversedAt: {
      type: Date,
      default: null,
    },
    reversedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reversalReason: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

// Index student for faster reporting
feeTransactionSchema.index({ student: 1 });
feeTransactionSchema.index({ status: 1, paymentDate: 1 });
feeTransactionSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model('FeeTransaction', feeTransactionSchema);

